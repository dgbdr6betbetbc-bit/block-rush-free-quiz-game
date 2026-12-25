# Forge Vision AI — ESP32-S3 local person detection

This is the AI firmware project for the Freenove ESP32-S3 camera board. It uses Espressif's quantized **PICO_S8_V1 pedestrian-detection model** through ESP-DL.

## What it does

- Captures a low-resolution JPEG frame from the onboard camera.
- Decodes the frame locally into RGB888.
- Runs the pedestrian-detection neural network on the ESP32-S3.
- Prints detected-person confidence scores and bounding boxes to USB serial.
- Keeps image processing on the board. This prototype does not connect to Wi-Fi, upload frames, save photos, or identify a person's identity.

This is a small vision-AI model, not a general ChatGPT-style language model. The ESP32-S3 is suitable for compact embedded inference, not for hosting a large conversational model.

## Important hardware check before flashing

The camera GPIO profile was copied from the Freenove ESP32-S3 WROOM starter notes already in this branch. The exact board SKU and camera sensor have not yet been confirmed from a readable board label or photograph. **Do not flash this build until the board's exact model, flash size, PSRAM type, and camera pinout are confirmed.**

The defaults currently target an ESP32-S3 with 8 MB flash and octal PSRAM. If the chip/module marking or board revision differs, the configuration and possibly the camera GPIO map must be changed first.

## Build

This project uses ESP-IDF 5.5.2 and Espressif Component Manager.

From an ESP-IDF terminal:

```bash
cd esp32s3-vision-starter/ForgeVisionAI
idf.py set-target esp32s3
idf.py build
```

The model component is pinned to pedestrian_detect ~0.3.4, which depends on ESP-DL ~3.3.14. The camera component is pinned to esp32-camera ^2.2.0.

A GitHub Actions workflow is included to build the project and publish the firmware binaries as an artifact.

## Flash layout

The project uses a single application partition beginning at 0x10000. The expected flash addresses are:

- Bootloader: 0x0000
- Partition table: 0x8000
- Application: 0x10000

Do not select **Erase All** in a flashing tool. The normal first flash will replace the firmware at the app partitions but should not format or change the removable microSD card. Verify the board's exact flash size and build output before programming.

## Runtime

Open the USB serial monitor at 115200 baud. After startup, expected messages include:

- `Forge Vision local AI starting.`
- `On-device pedestrian AI is loaded.`
- `PERSON score=...` when a person is detected.
- `No person detected ...` when the current frame contains no detected person.

The camera/model combination has not yet been tested on the user's physical board. Detection quality and frame rate need real-hardware testing.

## Source references

- Espressif pedestrian detector model and performance: https://github.com/espressif/esp-dl/tree/master/models/pedestrian_detect
- ESP-DL example and ESP-IDF support: https://components.espressif.com/components/espressif/esp-dl/versions/3.3.14/examples/pedestrian_detect
- Espressif camera driver: https://github.com/espressif/esp32-camera
