import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = { isServerless: true, BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test', CLOUDINARY_URL: undefined };
vi.mock('../../../src/config/env.js', () => ({ env }));
vi.mock('@vercel/blob', () => ({ put: vi.fn() }));
vi.mock('cloudinary', () => ({ v2: { uploader: { upload_stream: vi.fn() } } }));

const { put } = await import('@vercel/blob');
const { v2: cloudinary } = await import('cloudinary');
const { storeImage } = await import('../../../src/services/upload.service.js');

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

beforeEach(() => {
  vi.clearAllMocks();
  env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';
  env.CLOUDINARY_URL = undefined;
  put.mockResolvedValue({ url: 'https://abc.public.blob.vercel-storage.com/proofs/x-rand.png' });
});

describe('storeImage on Vercel Blob', () => {
  it('uploads to the blob store and returns its public URL', async () => {
    const url = await storeImage({ buffer: png }, 'proofs');

    expect(url).toBe('https://abc.public.blob.vercel-storage.com/proofs/x-rand.png');
    const [pathname, body, options] = put.mock.calls[0];
    expect(pathname).toMatch(/^proofs\/[a-f0-9]{16}\.png$/);
    expect(body).toBe(png);
    expect(options).toMatchObject({ access: 'public', contentType: 'image/png', addRandomSuffix: true, token: 'vercel_blob_rw_test' });
  });

  it('still checks the file really is an image first', async () => {
    await expect(storeImage({ buffer: Buffer.from('not an image') }, 'proofs')).rejects.toMatchObject({ status: 400 });
    expect(put).not.toHaveBeenCalled();
  });

  it('ignores a blank or malformed Cloudinary setting', async () => {
    env.CLOUDINARY_URL = 'placeholder';
    await storeImage({ buffer: png }, 'proofs');
    expect(put).toHaveBeenCalled();
    expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
  });

  it('explains what to configure when no storage is set on serverless', async () => {
    env.BLOB_READ_WRITE_TOKEN = undefined;
    await expect(storeImage({ buffer: png }, 'proofs')).rejects.toMatchObject({ status: 503, code: 'UPLOADS_NOT_CONFIGURED' });
  });
});
