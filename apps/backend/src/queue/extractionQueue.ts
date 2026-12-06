import { Queue } from 'bullmq';
import { prisma } from '@repo/db';
import { redisConnection } from './connection';

export const EXTRACTION_QUEUE_NAME = 'document-extraction';

export interface ExtractionJobData {
  versionId: string;
}

export const extractionQueue = new Queue<ExtractionJobData>(EXTRACTION_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000, // 2s, 4s, 8s
    },
    removeOnComplete: true, // Keep Redis memory clean; Postgres is our source of truth
    removeOnFail: true,
  },
});

/**
 * Safely enqueues a document version for extraction.
 * Uses a deterministic jobId so duplicate enqueue calls are ignored while active.
 */
export async function enqueueExtraction(versionId: string): Promise<void> {
  try {
    await extractionQueue.add(
      'extract-version',
      { versionId },
      { jobId: `extract-${versionId}` }
    );
  } catch (err) {
    console.error(`Failed to enqueue version ${versionId} to Redis:`, err);
    // Mark as failed in Postgres so the user sees it and can retry later
    await prisma.documentVersion.update({
      where: { id: versionId },
      data: {
        status: 'failed',
        errorMessage: 'Failed to queue job in Redis. Please retry.',
      },
    });
  }
}

/**
 * Runs on server boot. If Redis was wiped (FLUSHALL) or the server crashed mid-job,
 * Postgres still shows versions stuck in 'queued' or 'extracting'. Re-queue them!
 */
export async function recoverStuckJobs(): Promise<void> {
  const stuckVersions = await prisma.documentVersion.findMany({
    where: {
      status: { in: ['queued', 'extracting'] },
    },
    select: { id: true, status: true },
  });

  if (stuckVersions.length === 0) return;

  console.log(`[Recovery] Found ${stuckVersions.length} incomplete job(s). Re-queueing...`);

  for (const version of stuckVersions) {
    // Reset 'extracting' back to 'queued' cleanly before re-enqueueing
    if (version.status === 'extracting') {
      await prisma.documentVersion.update({
        where: { id: version.id },
        data: { status: 'queued' },
      });
    }
    await enqueueExtraction(version.id);
  }
}