# Hardware notes and next steps

## Confirmed from Freenove documentation

For the FNK0083 ESP32-S3 WROOM camera kit:
- Dual-core ESP32-S3, up to 240 MHz.
- Freenove product page lists 8 MB flash and 8 MB PSRAM.
- A camera and microSD slot are onboard.
- The kit includes a removable 1 GB microSD card and card reader.
- Camera GPIOs and microSD GPIOs are listed in the README.

The removable 1 GB microSD card is for files and logs. It is not RAM and does not increase the memory available to run an AI model. The chip's PSRAM is the working memory used by camera buffers and small inference models.

## Why this first firmware is not called an AI detector

The first milestone checks that the exact camera pin map works, the card can be read/written, and the board can process low-resolution frames locally. It uses frame differences to report motion changes. It cannot determine whether the moving thing is a person, pet, vehicle, shadow, or lighting change.

The next milestone should add a tested person/pedestrian model compatible with the ESP32-S3 and this camera. It should run on-device and avoid uploading images by default.

## Safety and privacy

Do not deploy this prototype as a security alarm or safety-critical person detector. It is an educational test and can miss motion or generate false alerts. Only operate the camera where you have permission and provide appropriate notice.
