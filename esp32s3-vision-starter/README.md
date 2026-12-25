# Forge Vision — ESP32-S3 Camera Starter

This is a separate starter project for the **red Freenove ESP32-S3 WROOM camera board** (the red N16R8-style board) and its included 1 GB microSD card.

## What this first version does

- Initializes the onboard camera using the Freenove ESP32-S3 WROOM camera pin map.
- Initializes the microSD card in 1-bit SDMMC mode.
- Writes and reads a harmless test file on the card.
- Captures small grayscale camera frames locally.
- Performs **basic frame-difference motion detection** and reports movement to the USB serial monitor.
- Does **not** upload images, run a web server, connect to Wi-Fi, identify people, or save camera images.

**Important:** Motion detection is not AI person recognition. It can notice changes in the picture (including lighting changes, shadows, or moving objects). This starter is a safe hardware bring-up step. A person/object classification model will be a later stage after confirming the exact camera sensor and verifying the camera works.

## Hardware details

Freenove's FNK0083 documentation lists an ESP32-S3 dual-core MCU, 8 MB flash, 8 MB PSRAM, camera, microSD slot, and an included 1 GB microSD card. Freenove documents this camera pin map:

| Camera signal | ESP32 GPIO |
|---|---:|
| SIOD / SCCB data | 4 |
| SIOC / SCCB clock | 5 |
| VSYNC | 6 |
| HREF | 7 |
| XCLK | 15 |
| D0 | 11 |
| D1 | 9 |
| D2 | 8 |
| D3 | 10 |
| D4 | 12 |
| D5 | 18 |
| D6 | 17 |
| D7 | 16 |
| PCLK | 13 |

The microSD slot uses GPIO 38 (CMD), GPIO 39 (CLK), and GPIO 40 (D0) in 1-bit mode.

The 1 GB microSD card is removable storage. It is not RAM or PSRAM, and it does not make the ESP32-S3 capable of running a large AI model.

## Arduino IDE setup

1. Install **Arduino IDE 2.x** on a computer that can compile and upload ESP32 firmware. On a Chromebook, this may require enabling the Linux development environment and installing Arduino IDE for Linux; USB serial access must also be available to the Linux environment.
2. In Arduino IDE, install Espressif's **esp32** board package using Boards Manager.
3. Select **ESP32S3 Dev Module**.
4. Set **PSRAM** to **OPI PSRAM**.
5. Set the flash size to match the exact module fitted to your board. Do not guess if the menu or module marking differs; check the board label/tutorial.
6. Enable **USB CDC On Boot** if that option is available.
7. Open `ForgeVisionMotionTest.ino` from this folder, select the connected port, and upload.
8. Open Serial Monitor at **115200 baud**.

This sketch uses the ESP32 Arduino camera and SD_MMC libraries. It is written for a current Espressif Arduino-ESP32 3.x board package. If compilation reports a camera-config field or SD_MMC API mismatch, stop and share the full error rather than changing random settings.

## First test

- Insert the supplied microSD card into the board's microSD slot.
- Connect the board with a USB data cable.
- Upload the sketch.
- Open Serial Monitor at 115200 baud.
- Confirm that the camera initializes and the SD card mounts.
- Move an object in front of the camera. The serial monitor may print `MOTION_CHANGE` when enough pixels change.

The test file `/forgevision_test.txt` contains only a hardware test message. No pictures or personal data are stored.

## Privacy and safety

- This version does not connect to Wi-Fi or expose a network camera endpoint.
- Camera processing stays on the ESP32-S3.
- It performs no face recognition or identity matching.
- Use it only where you have permission to operate a camera, and tell people when camera monitoring is in use.
- Motion alerts are experimental and can produce false positives and false negatives. Do not use this prototype for safety-critical security decisions.

## Next development stage

After the camera and microSD tests pass, add a supported on-device person/pedestrian detection model (for example, an ESP-WHO-compatible model or a properly converted TinyML model). The model, input size, quantization, and actual frame rate must be tested on this exact board before describing it as an AI person detector.

## References

- Freenove FNK0083 product and kit specifications: https://store.freenove.com/products/fnk0083
- Freenove FNK0083 documentation: https://docs.freenove.com/projects/fnk0083/en/latest/fnk0083/codes/C/Preface.html
- Freenove ESP32-S3 WROOM board source examples: https://github.com/Freenove/Freenove_ESP32_S3_WROOM_Board
- Espressif camera driver: https://github.com/espressif/esp32-camera
- Espressif ESP-WHO vision framework: https://github.com/espressif/esp-who
