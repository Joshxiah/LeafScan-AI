/**
 * Photo export routes for LeafScan AI ("Download Photos" in the admin web).
 *
 * Mounted at /api/photo-export in app.ts. Admin only.
 *   - GET /summary   counts + sizes per disease folder (called with the Authorization header)
 *   - GET /download  the ZIP
 *   - GET /folder/:folder  one page of the photos in one folder (the "view photos" modal)
 *   - GET /image/:scanId   one photo (admin only; the token may be a ?token= query param)
 */

import { Router } from 'express';

import * as photoExportController from '../controllers/photoExport.controller';
import {
  authenticate,
  authenticateStream,
  requireAdmin,
} from '../middleware/auth.middleware';

const router = Router();

router.get('/summary', authenticate, requireAdmin, photoExportController.getSummary);

/**
 * The browser downloads the ZIP by opening this URL directly (a fetch()
 * would have to hold the whole ZIP in memory), and a plain navigation
 * cannot set an Authorization header - so, like /uploads, this one also
 * accepts the token as a "token" query parameter.
 */
router.get('/download', authenticateStream, requireAdmin, photoExportController.downloadZip);

router.get('/folder/:folder', authenticate, requireAdmin, photoExportController.getFolderPhotos);

/**
 * Loaded by <img> tags (no Authorization header possible), hence
 * authenticateStream - and requireAdmin, so a farmer's token cannot read
 * other farmers' photos through here.
 */
router.get('/image/:scanId', authenticateStream, requireAdmin, photoExportController.getPhotoImage);

export default router;
