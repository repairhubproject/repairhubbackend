import crypto from 'crypto';
import { asyncH } from '../middleware/error.js';

const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
const API_KEY = process.env.CLOUDINARY_API_KEY;
const API_SECRET = process.env.CLOUDINARY_API_SECRET;
const FOLDER = process.env.CLOUDINARY_UPLOAD_FOLDER || 'repairhub';

const configured = !!(CLOUD_NAME && API_KEY && API_SECRET);

// POST /api/uploads/signature — returns signed params for a direct-to-Cloudinary
// upload from the frontend/mobile app. The client then POSTs the file plus these
// fields to upload_url and sends the returned secure_url to our API (e.g. in
// repair request photos or id_document_url).
export const getUploadSignature = asyncH(async (req, res) => {
  const timestamp = Math.floor(Date.now() / 1000);
  if (!configured) {
    return res.json({
      mock_mode: true,
      message: 'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env. In the meantime, send any image URL to the API.',
      timestamp,
      folder: FOLDER,
    });
  }
  // Cloudinary signature: sha1 of the sorted params + API secret.
  const toSign = `folder=${FOLDER}&timestamp=${timestamp}`;
  const signature = crypto.createHash('sha1').update(toSign + API_SECRET).digest('hex');
  res.json({
    mock_mode: false,
    cloud_name: CLOUD_NAME,
    api_key: API_KEY,
    timestamp,
    folder: FOLDER,
    signature,
    upload_url: `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/auto/upload`,
  });
});
