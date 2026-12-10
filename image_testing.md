# Image integration test rules

- Use base64-encoded images for all poster extraction tests.
- Accept JPEG, PNG, or WEBP only; transcode other formats before upload.
- Use non-blank images with real visual features.
- Resize oversized images and use the correct MIME type after any conversion.
- For animated images, test only the first frame.