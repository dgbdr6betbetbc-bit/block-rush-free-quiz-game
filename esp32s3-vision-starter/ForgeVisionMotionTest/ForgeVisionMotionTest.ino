/*
  Forge Vision — ESP32-S3 Camera + microSD bring-up

  Hardware target: Freenove ESP32-S3 WROOM camera board (red PCB).
  Camera pin map and SD pins are from Freenove's FNK0083 documentation.

  This is a LOCAL motion-change prototype, not AI person recognition.
  It does not use Wi-Fi, start a web server, or save camera images.
*/

#include <Arduino.h>
#include "esp_camera.h"
#include "FS.h"
#include "SD_MMC.h"

// Freenove ESP32-S3 WROOM camera pin map.
static constexpr int CAM_PIN_PWDN  = -1;
static constexpr int CAM_PIN_RESET = -1;
static constexpr int CAM_PIN_XCLK  = 15;
static constexpr int CAM_PIN_SIOD  = 4;
static constexpr int CAM_PIN_SIOC  = 5;
static constexpr int CAM_PIN_D7    = 16;
static constexpr int CAM_PIN_D6    = 17;
static constexpr int CAM_PIN_D5    = 18;
static constexpr int CAM_PIN_D4    = 12;
static constexpr int CAM_PIN_D3    = 10;
static constexpr int CAM_PIN_D2    = 8;
static constexpr int CAM_PIN_D1    = 9;
static constexpr int CAM_PIN_D0    = 11;
static constexpr int CAM_PIN_VSYNC = 6;
static constexpr int CAM_PIN_HREF  = 7;
static constexpr int CAM_PIN_PCLK  = 13;

// Freenove microSD slot, 1-bit SDMMC mode.
static constexpr int SD_PIN_CLK = 39;
static constexpr int SD_PIN_CMD = 38;
static constexpr int SD_PIN_D0  = 40;

// QQVGA grayscale = 160 x 120 = 19,200 bytes.
static constexpr size_t FRAME_PIXELS = 160U * 120U;
static uint8_t previousFrame[FRAME_PIXELS];
static bool havePreviousFrame = false;

static constexpr uint8_t PIXEL_DIFFERENCE_THRESHOLD = 22;
static constexpr float CHANGED_PIXEL_PERCENT_THRESHOLD = 8.0f;
static constexpr uint32_t ALERT_COOLDOWN_MS = 3000;
static uint32_t lastMotionAlertMs = 0;

static bool initializeCamera() {
  camera_config_t config = {};

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;

  config.pin_d0 = CAM_PIN_D0;
  config.pin_d1 = CAM_PIN_D1;
  config.pin_d2 = CAM_PIN_D2;
  config.pin_d3 = CAM_PIN_D3;
  config.pin_d4 = CAM_PIN_D4;
  config.pin_d5 = CAM_PIN_D5;
  config.pin_d6 = CAM_PIN_D6;
  config.pin_d7 = CAM_PIN_D7;

  config.pin_xclk = CAM_PIN_XCLK;
  config.pin_pclk = CAM_PIN_PCLK;
  config.pin_vsync = CAM_PIN_VSYNC;
  config.pin_href = CAM_PIN_HREF;
  config.pin_sccb_sda = CAM_PIN_SIOD;
  config.pin_sccb_scl = CAM_PIN_SIOC;
  config.pin_pwdn = CAM_PIN_PWDN;
  config.pin_reset = CAM_PIN_RESET;

  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_GRAYSCALE;
  config.frame_size = FRAMESIZE_QQVGA;
  config.fb_count = 2;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.grab_mode = CAMERA_GRAB_LATEST;

  const esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("ERROR: Camera initialization failed (0x%x)\n", err);
    return false;
  }

  sensor_t *sensor = esp_camera_sensor_get();
  if (sensor != nullptr) {
    // Keep the first test predictable. Auto exposure/white balance remain
    // controlled by the camera sensor defaults.
    sensor->set_framesize(sensor, FRAMESIZE_QQVGA);
  }

  Serial.println("Camera initialized: 160x120 grayscale.");
  return true;
}

static bool initializeAndTestSD() {
  // setPins order: CLK, CMD, D0, D1, D2, D3.
  if (!SD_MMC.setPins(SD_PIN_CLK, SD_PIN_CMD, SD_PIN_D0)) {
    Serial.println("ERROR: Could not configure microSD GPIO pins.");
    return false;
  }

  // true = 1-bit bus; false = do not format a card automatically.
  if (!SD_MMC.begin("/sdcard", true, false)) {
    Serial.println("ERROR: microSD mount failed. Card was NOT formatted.");
    return false;
  }

  const uint8_t cardType = SD_MMC.cardType();
  if (cardType == CARD_NONE) {
    Serial.println("ERROR: No microSD card detected.");
    SD_MMC.end();
    return false;
  }

  Serial.printf("microSD mounted. Card size: %llu MB\n",
                SD_MMC.cardSize() / (1024ULL * 1024ULL));

  // A harmless text file verifies read/write access. No images or personal
  // information are written by this prototype.
  const char *testPath = "/forgevision_test.txt";
  File out = SD_MMC.open(testPath, FILE_WRITE);
  if (!out) {
    Serial.println("ERROR: Could not create microSD test file.");
    SD_MMC.end();
    return false;
  }

  out.println("Forge Vision microSD test: OK");
  out.flush();
  out.close();

  File in = SD_MMC.open(testPath, FILE_READ);
  if (!in) {
    Serial.println("ERROR: Could not read microSD test file.");
    SD_MMC.end();
    return false;
  }

  String line = in.readStringUntil('\n');
  in.close();

  if (!line.startsWith("Forge Vision microSD test: OK")) {
    Serial.println("ERROR: microSD read-back did not match.");
    SD_MMC.end();
    return false;
  }

  Serial.println("microSD read/write test passed.");
  return true;
}

static void checkForMotionChange() {
  camera_fb_t *frame = esp_camera_fb_get();
  if (frame == nullptr) {
    Serial.println("WARNING: Camera frame capture failed.");
    return;
  }

  if (frame->format != PIXFORMAT_GRAYSCALE ||
      frame->len != FRAME_PIXELS) {
    Serial.printf("WARNING: Unexpected frame format/size (%u bytes).\n",
                  static_cast<unsigned>(frame->len));
    esp_camera_fb_return(frame);
    return;
  }

  if (!havePreviousFrame) {
    memcpy(previousFrame, frame->buf, FRAME_PIXELS);
    havePreviousFrame = true;
    esp_camera_fb_return(frame);
    Serial.println("Motion baseline captured.");
    return;
  }

  size_t changedPixels = 0;
  for (size_t i = 0; i < FRAME_PIXELS; ++i) {
    const int difference =
        abs(static_cast<int>(frame->buf[i]) -
            static_cast<int>(previousFrame[i]));

    if (difference >= PIXEL_DIFFERENCE_THRESHOLD) {
      ++changedPixels;
    }
  }

  // Compare consecutive frames, then update the baseline. Large lighting
  // changes can also trigger this basic motion-change detector.
  memcpy(previousFrame, frame->buf, FRAME_PIXELS);
  esp_camera_fb_return(frame);

  const float changedPercent =
      (100.0f * static_cast<float>(changedPixels)) /
      static_cast<float>(FRAME_PIXELS);

  const uint32_t now = millis();
  if (changedPercent >= CHANGED_PIXEL_PERCENT_THRESHOLD &&
      (now - lastMotionAlertMs >= ALERT_COOLDOWN_MS)) {
    lastMotionAlertMs = now;
    Serial.printf("MOTION_CHANGE: %.1f%% of sampled pixels changed.\n",
                  changedPercent);
  }
}

void setup() {
  Serial.begin(115200);
  delay(1200);

  Serial.println();
  Serial.println("========================================");
  Serial.println(" Forge Vision — ESP32-S3 Camera Starter ");
  Serial.println(" Local motion-change test; no Wi-Fi     ");
  Serial.println("========================================");

  if (!psramFound()) {
    Serial.println("WARNING: PSRAM was not detected. Check the Arduino PSRAM setting.");
  } else {
    Serial.printf("PSRAM detected: %u bytes.\n",
                  static_cast<unsigned>(ESP.getPsramSize()));
  }

  if (!initializeAndTestSD()) {
    Serial.println("microSD test did not pass. Camera test will continue.");
  }

  if (!initializeCamera()) {
    Serial.println("STOP: Camera setup failed. Check board model and camera connection.");
    while (true) {
      delay(1000);
    }
  }

  Serial.println("Ready. Move an object in front of the camera to test motion changes.");
  Serial.println("This is motion detection only, not person/identity recognition.");
}

void loop() {
  checkForMotionChange();
  delay(120);
}
