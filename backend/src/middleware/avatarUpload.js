import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { fileTypeFromFile } from 'file-type';
import { getUploadRoot } from '../controllers/settingsController.js';

const allowedTypes = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getUploadRoot()),
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.upload`),
  }),
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1,
    fields: 5,
    parts: 6,
    fieldSize: 1024,
  },
});

export function receiveAndVerifyAvatar(req, res, next) {
  upload.single('avatar')(req, res, async (uploadError) => {
    if (uploadError) {
      const status = uploadError.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ message: uploadError.message || 'Upload failed' });
    }
    if (!req.file) return next();

    const temporaryPath = req.file.path;
    try {
      const detected = await fileTypeFromFile(temporaryPath);
      const extension = detected && allowedTypes.get(detected.mime);
      if (!extension) {
        await fs.unlink(temporaryPath).catch(() => {});
        return res.status(400).json({ message: 'Only JPEG, PNG, or WebP images are allowed' });
      }
      const filename = `${path.basename(temporaryPath, '.upload')}${extension}`;
      const finalPath = path.join(getUploadRoot(), filename);
      await fs.rename(temporaryPath, finalPath);
      req.file.filename = filename;
      req.file.mimetype = detected.mime;
      return next();
    } catch {
      await fs.unlink(temporaryPath).catch(() => {});
      return res.status(400).json({ message: 'Could not verify uploaded image' });
    }
  });
}
