import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const SAFE_FILENAME_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/i;

/**
 * Detect genuine image type by inspecting binary magic bytes.
 * Never trusts client-provided Content-Type or filename extension alone.
 */
function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mimeType: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: '.png', mimeType: 'image/png' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mimeType: 'image/webp' };
  }

  // AVIF: ....ftyp(avif|avis|mif1|msf1)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1' || brand === 'msf1') {
      return { ext: '.avif', mimeType: 'image/avif' };
    }
  }

  return null;
}

export function createImageUploadManager(rootDir) {
  const uploadsDir = path.resolve(rootDir, 'uploads');

  function ensureUploadsDir() {
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true, mode: 0o755 });
    }
  }

  function resolveSafeUploadPath(filename) {
    if (typeof filename !== 'string' || !SAFE_FILENAME_REGEX.test(filename)) {
      return null;
    }
    const resolved = path.resolve(uploadsDir, path.basename(filename));
    if (!resolved.startsWith(uploadsDir + path.sep)) {
      return null;
    }
    return resolved;
  }

  function saveImageBuffer(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return { status: 400, body: { error: 'Please select an image file to upload.' } };
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      return { status: 413, body: { error: 'Image must be 5 MB or smaller.' } };
    }
    const detected = detectImageType(buffer);
    if (!detected) {
      return {
        status: 400,
        body: { error: 'Unsupported or invalid image file. Upload JPG, PNG, WebP, or AVIF.' },
      };
    }

    ensureUploadsDir();
    const filename = `${crypto.randomUUID()}${detected.ext}`;
    const targetPath = resolveSafeUploadPath(filename);
    if (!targetPath) {
      return { status: 500, body: { error: 'Could not allocate safe upload path.' } };
    }

    fs.writeFileSync(targetPath, buffer, { mode: 0o644 });
    return {
      status: 201,
      body: {
        url: `/uploads/${filename}`,
        filename,
        size: buffer.length,
        mimeType: detected.mimeType,
      },
    };
  }

  function listUploads() {
    ensureUploadsDir();
    try {
      const files = fs
        .readdirSync(uploadsDir)
        .filter((f) => SAFE_FILENAME_REGEX.test(f))
        .map((filename) => {
          const fullPath = resolveSafeUploadPath(filename);
          const stat = fs.statSync(fullPath);
          return {
            url: `/uploads/${filename}`,
            filename,
            size: stat.size,
            uploadedAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1));
      return { status: 200, body: { files } };
    } catch {
      return { status: 500, body: { error: 'Unable to read uploaded images.' } };
    }
  }

  function deleteUpload(filename) {
    const targetPath = resolveSafeUploadPath(filename);
    if (!targetPath) {
      return { status: 400, body: { error: 'Invalid filename.' } };
    }
    if (!fs.existsSync(targetPath)) {
      return { status: 404, body: { error: 'Image not found.' } };
    }
    fs.unlinkSync(targetPath);
    return { status: 200, body: { success: true } };
  }

  function createStaticMiddleware() {
    ensureUploadsDir();
    return express.static(uploadsDir, {
      maxAge: '1y',
      immutable: true,
      dotfiles: 'deny',
      index: false,
      setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', 'inline');
        const ext = path.extname(filePath).toLowerCase();
        if (ext === '.jpg' || ext === '.jpeg') res.setHeader('Content-Type', 'image/jpeg');
        else if (ext === '.png') res.setHeader('Content-Type', 'image/png');
        else if (ext === '.webp') res.setHeader('Content-Type', 'image/webp');
        else if (ext === '.avif') res.setHeader('Content-Type', 'image/avif');
      },
    });
  }

  return {
    uploadsDir,
    saveImageBuffer,
    listUploads,
    deleteUpload,
    createStaticMiddleware,
  };
}
