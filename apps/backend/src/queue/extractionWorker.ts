import { Worker, Job } from 'bullmq';
import { prisma } from "@repo/db";
import { redisConnection } from './connection';
import { EXTRACTION_QUEUE_NAME } from './extractionQueue';
import type {ExtractionJobData} from "./extractionQueue"

export function startExtractionWorker() {
  const worker = new Worker<ExtractionJobData>(
    EXTRACTION_QUEUE_NAME,
    async (job: Job<ExtractionJobData>) => {
      const { versionId } = job.data;
      console.log(`[Worker] Starting extraction for version: ${versionId}`);

      // 1. Fetch version + parent document type from Postgres
      const version = await prisma.documentVersion.findUnique({
        where: { id: versionId },
        include: { document: true },
      });

      if (!version) {
        console.warn(`[Worker] Version ${versionId} not found in DB, skipping.`);
        return;
      }

      // Idempotency guard: if already extracted, do nothing
      if (version.status === 'extracted') {
        console.log(`[Worker] Version ${versionId} already extracted, skipping.`);
        return;
      }

      // 2. Mark status as 'extracting'
      await prisma.documentVersion.update({
        where: { id: versionId },
        data: { status: 'extracting', errorMessage: null },
      });

      // TODO (Next Step):
      // A. Parse PDF from version.filePath -> save rawText to DB
      // B. Call LLM with rawText + expected-fields.json for version.document.type
      // C. Validate verbatim quotes & save ExtractedValues (with v1 carry-over if v > 1)

      // 3. Mark status as 'extracted'
      await prisma.documentVersion.update({
        where: { id: versionId },
        data: { status: 'extracted' },
      });

      console.log(`[Worker] Completed extraction for version: ${versionId}`);
    },
    {
      connection: redisConnection,
      concurrency: 2, // Process up to 2 PDFs concurrently
    }
  );

  // Only mark the DB record as 'failed' once all retry attempts are exhausted
  worker.on('failed', async (job, err) => {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 1;
    if (job.attemptsMade >= maxAttempts) {
      console.error(`[Worker] Job ${job.id} permanently failed:`, err.message);
      await prisma.documentVersion.update({
        where: { id: job.data.versionId },
        data: {
          status: 'failed',
          errorMessage: err.message || 'Unknown extraction error',
        },
      });
    } else {
      console.warn(
        `[Worker] Job ${job.id} failed attempt ${job.attemptsMade}/${maxAttempts}, retrying...`
      );
    }
  });

  return worker;
}