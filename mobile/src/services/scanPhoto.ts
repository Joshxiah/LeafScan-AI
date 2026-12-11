/**
 * Scans ONE leaf photo - the single place that decides how a photo gets scanned.
 * The camera screen calls it right after the shutter or the gallery pick (there
 * is no review step any more).
 *
 *   Online ........ upload the photo (POST /api/uploads), then have the server
 *                   classify it (POST /api/detections/scan), which runs the real
 *                   model and records the scan. The verdict is also logged to
 *                   src/services/scanLog.ts.
 *   No internet ... the same model runs on the phone (onDeviceScan.ts), the
 *                   result is there straight away, and the photo + that result
 *                   are queued (pendingScans.ts). The queue uploads the photo and
 *                   has the server re-classify it once the phone is back online.
 *                   This is also the fallback when the connection drops mid-scan.
 *   No on-device
 *   model ......... (Expo Go, web) the photo is just queued for the server to scan
 *                   later: the caller shows its "Saved offline" screen.
 *
 * A photo that is not a corn leaf throws an ApiError (NOT_A_CORN_LEAF / NOT_CORN,
 * see isInvalidImageError) before anything is saved. Every other failure throws
 * too, so the caller can offer "Try again".
 */

import { ApiError } from './api';
import { isDefinitelyOffline } from './connectivity';
import { scanLeaf } from './detection.service';
import { classifyOnDevice } from './onDeviceScan';
import { queuePendingScan } from './pendingScans';
import { addScan, ScanEntry } from './scanLog';
import { uploadLeafImage, UploadResult } from './upload.service';

export type ScanPhotoOutcome =
  /** The photo was scanned: show this on the Diagnosis screen. */
  | { kind: 'scan'; scan: ScanEntry }
  /** No connection and this build cannot scan on the phone: the photo is queued for later. */
  | { kind: 'savedOffline' };

/**
 * What one photo has already got through. Keep ONE per photo and pass it to every
 * scanPhoto() call for that photo, so "Try again" after a failed scan does not upload
 * the same photo twice. Start a fresh one ({}) for a new photo.
 */
export interface ScanPhotoAttempt {
  uploaded?: UploadResult;
}

/**
 * Scans `imageUri` and resolves with what to show next.
 * `userId` is the signed-in farmer; without one nothing can be queued, so the
 * on-device fallback is skipped and the error is thrown instead.
 */
export async function scanPhoto(
  imageUri: string,
  userId: number | undefined,
  attempt: ScanPhotoAttempt = {}
): Promise<ScanPhotoOutcome> {
  try {
    // No internet at all: do not even try the server. Scan on the phone now.
    if (userId !== undefined && (await isDefinitelyOffline())) {
      return await scanOnPhone(imageUri, userId, attempt.uploaded?.imagePath);
    }

    // Keep an earlier successful upload, so a retry after a failed scan does not
    // upload the same photo twice.
    const uploaded = attempt.uploaded ?? (await uploadLeafImage(imageUri));
    attempt.uploaded = uploaded;

    const result = await scanLeaf(uploaded.imagePath);

    // The server already recorded this scan when it classified it; the on-device
    // log is just the offline fallback for Home / History.
    let scan: ScanEntry = {
      id: `${Date.now()}`,
      classLabel: result.classLabel,
      confidence: result.confidence,
      confidenceLevel: result.confidenceLevel,
      riskLevel: result.riskLevel,
      scannedAt: new Date(),
      imagePath: uploaded.imagePath,
      imageUrl: uploaded.imageUrl,
    };
    if (userId !== undefined) scan = await addScan(userId, scan);

    // Show the farmer's own photo on the Diagnosis screen.
    return { kind: 'scan', scan: { ...scan, localUri: imageUri } };
  } catch (error) {
    // The connection failed on the way: scan on the phone instead of showing an
    // error. Wi-Fi with no internet behind it does not fail fast, it just hangs
    // until the upload times out - treated the same, but only while the photo was
    // still uploading. A timeout during the scan itself may already have been
    // recorded by the server, so that stays an error the farmer can retry (queuing
    // it could scan the same photo twice).
    const noConnection =
      error instanceof ApiError &&
      (error.code === 'NETWORK_ERROR' ||
        (error.code === 'REQUEST_TIMEOUT' && attempt.uploaded === undefined));

    if (userId !== undefined && noConnection) {
      return scanOnPhone(imageUri, userId, attempt.uploaded?.imagePath);
    }

    throw error;
  }
}

/**
 * Scans the leaf with the on-device model and queues the photo with that result, so
 * the farmer sees a diagnosis right now and the upload happens whenever there is
 * internet. Throws for a photo that is not a leaf (NOT_A_CORN_LEAF / NOT_CORN) before
 * anything is queued, so nothing is saved for it. If the phone cannot scan at all - no
 * model in this build (Expo Go, web), or it failed - the photo is just saved for the
 * server to scan later, so the farmer is never blocked.
 */
async function scanOnPhone(
  imageUri: string,
  userId: number,
  uploadedPath: string | undefined
): Promise<ScanPhotoOutcome> {
  try {
    const verdict = await classifyOnDevice(imageUri);
    const queued = await queuePendingScan(userId, { imageUri, imagePath: uploadedPath, verdict });

    if (queued.classLabel && queued.confidence !== undefined) {
      // The queue entry IS the saved scan (Home / History list it from there), so it is
      // not also added to the on-device log.
      return {
        kind: 'scan',
        scan: {
          id: `pending-${queued.id}`,
          classLabel: queued.classLabel,
          confidence: queued.confidence,
          confidenceLevel: queued.confidenceLevel,
          scannedAt: new Date(queued.scannedAt),
          localUri: queued.localUri,
          pending: true,
        },
      };
    }

    return { kind: 'savedOffline' };
  } catch (error) {
    if (error instanceof ApiError) throw error; // "not a corn leaf": tell the farmer

    console.warn('[scan] Could not scan on the phone, saving the photo for later:', error);
    await queuePendingScan(userId, { imageUri, imagePath: uploadedPath });
    return { kind: 'savedOffline' };
  }
}
