// Unified Express Server for Local Dev, AI Studio Preview & Hostinger Node.js Production
import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createAdminAuthManager } from './server/adminAuth.js';
import { createImageUploadManager, MAX_IMAGE_BYTES } from './server/imageUpload.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const distPath = path.resolve(__dirname, 'dist');
const indexPath = path.resolve(distPath, 'index.html');
const isProduction =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && fs.existsSync(indexPath));

const adminAuth = createAdminAuthManager(__dirname);
const imageUploads = createImageUploadManager(__dirname);

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline security headers (avoid X-Frame-Options so preview iframe works cleanly)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// 1. Health check endpoint for Hostinger load balancers & monitoring
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    app: 'ATTRXNWEAR',
  });
});

// 2. JSON body parser scoped to API routes (raw parser handles image uploads separately)
const jsonParser = express.json({ limit: '100kb' });
const rawImageParser = express.raw({
  type: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'application/octet-stream'],
  limit: MAX_IMAGE_BYTES,
});

// --- Admin Authentication & Google Authenticator (TOTP 2FA) API ---
app.get('/api/admin/auth/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(adminAuth.getStatus());
});

app.post('/api/admin/auth/setup', jsonParser, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = await adminAuth.runFirstRunSetup({
    username: req.body?.username,
    password: req.body?.password,
    confirmPassword: req.body?.confirmPassword,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/auth/login', jsonParser, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = await adminAuth.loginStepOne({
    username: req.body?.username,
    password: req.body?.password,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/auth/verify-totp', jsonParser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = adminAuth.verifyTotpStepTwo({
    challengeToken: req.body?.challengeToken,
    code: req.body?.code,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/auth/enroll-confirm', jsonParser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = adminAuth.confirmEnrollment({
    challengeToken: req.body?.challengeToken,
    code: req.body?.code,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

app.get('/api/admin/auth/me', adminAuth.requireAdminAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    authenticated: true,
    username: req.adminSession.username,
    ...adminAuth.getStatus(),
  });
});

app.post('/api/admin/auth/logout', adminAuth.requireAdminAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = adminAuth.logout(req);
  res.status(result.status).json(result.body);
});

// --- Protected Admin Security Management ---
app.post('/api/admin/security/change-password', adminAuth.requireAdminAuth, jsonParser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = adminAuth.changePassword({
    currentPassword: req.body?.currentPassword,
    currentCode: req.body?.currentCode,
    newPassword: req.body?.newPassword,
    confirmPassword: req.body?.confirmPassword,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/security/totp-reset-init', adminAuth.requireAdminAuth, jsonParser, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = await adminAuth.initTotpReset({
    currentPassword: req.body?.currentPassword,
    currentCode: req.body?.currentCode,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/security/totp-reset-confirm', adminAuth.requireAdminAuth, jsonParser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const result = adminAuth.confirmTotpReset({
    resetToken: req.body?.resetToken,
    newCode: req.body?.newCode,
    ip: req.ip,
  });
  res.status(result.status).json(result.body);
});

// --- Protected Direct Image Upload API ---
app.post('/api/admin/upload', adminAuth.requireAdminAuth, rawImageParser, (req, res) => {
  const result = imageUploads.saveImageBuffer(req.body);
  res.status(result.status).json(result.body);
});

app.get('/api/admin/uploads', adminAuth.requireAdminAuth, (req, res) => {
  const result = imageUploads.listUploads();
  res.status(result.status).json(result.body);
});

app.delete('/api/admin/uploads/:filename', adminAuth.requireAdminAuth, (req, res) => {
  const result = imageUploads.deleteUpload(req.params.filename);
  res.status(result.status).json(result.body);
});

// Handle body-parser errors (oversized payload / malformed JSON) cleanly as JSON
app.use('/api', (err, req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'File is too large. Maximum allowed size is 5 MB.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request payload.' });
  }
  next(err);
});

// Return JSON 404 for unknown API routes instead of index.html
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// 3. Serve uploaded product & banner images safely
app.use('/uploads', imageUploads.createStaticMiddleware());

// 4. Serve frontend (Vite dev middleware in dev, compiled dist/ in production)
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(
      express.static(distPath, {
        maxAge: '1y',
        immutable: true,
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );

    app.get('*', (req, res) => {
      res.sendFile(indexPath);
    });
  } else {
    app.get('*', (req, res) => {
      res.status(503).send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>ATTRXNWEAR - Build Required</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #fafafa; color: #171717; }
              .card { background: white; border: 1px solid #e5e5e5; padding: 2rem; border-radius: 12px; max-width: 500px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
              code { background: #f4f4f5; padding: 2px 6px; border-radius: 4px; font-size: 0.9em; }
            </style>
          </head>
          <body>
            <div class="card">
              <h2>Building ATTRXNWEAR...</h2>
              <p>The production distribution directory (<code>dist/</code>) is not yet compiled.</p>
              <p>Please run <code>npm run build</code> in your Hostinger Terminal or SSH, then restart the application.</p>
            </div>
          </body>
        </html>
      `);
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(
      `[ATTRXNWEAR] ${isProduction ? 'Production' : 'Development'} server running at http://${HOST}:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
