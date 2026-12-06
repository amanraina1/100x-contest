import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { prisma } from '@repo/db';
import { enqueueExtraction } from './queue/extractionQueue';

const router = express.Router();

// Ensure uploads directory exists on disk
const UPLOAD_DIR = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Configure Multer to save PDFs with a unique filename
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const uniqueName = `${randomUUID()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'application/pdf') {
      return cb(new Error('Only PDF files are allowed'));
    }
    cb(null, true);
  },
});

// POST /documents
router.post('/', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const file = req.file;
    const { type, title } = req.body;

    if (!file) {
      return res.status(400).json({ error: 'PDF file is required' });
    }
    if (!type) {
      // Clean up the uploaded file if validation fails
      fs.unlinkSync(file.path);
      return res.status(400).json({ error: 'Document type is required' });
    }

    // Store a relative path so it stays portable across restarts/containers
    const relativeFilePath = path.relative(process.cwd(), file.path);

    // Save Document and Version 1 atomically in Postgres
    const result = await prisma.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          title: title || file.originalname,
          type,
        },
      });

      const version = await tx.documentVersion.create({
        data: {
          documentId: doc.id,
          versionNumber: 1,
          filePath: relativeFilePath,
          status: 'queued',
        },
      });

      const updatedDoc = await tx.document.update({
        where: { id: doc.id },
        data: { currentVersionId: version.id },
      });

      return { document: updatedDoc, version };
    });

    // Next step -> Push { documentId, versionId } to BullMQ (Redis) here!
    await enqueueExtraction(result.version.id);

    return res.status(201).json({
      id: result.document.id,
      title: result.document.title,
      type: result.document.type,
      currentVersionId: result.version.id,
      status: result.version.status,
    });
  } catch (error) {
    console.error('Upload error:', error);
    return res.status(500).json({ error: 'Failed to save uploaded document' });
  }
});

export default router;