#include <new>

#include "esp_camera.h"
#include "esp_err.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#include "dl_image_jpeg.hpp"
#include "pedestrian_detect.hpp"

namespace {

static const char *TAG = "FORGE_VISION_AI";

// Freenove ESP32-S3 WROOM camera pin map currently recorded in this
// repository's starter notes. Confirm the exact board revision before flash.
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

static esp_err_t initialize_camera()
{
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

    // JPEG keeps camera DMA/PSRAM pressure lower than raw RGB capture.
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_JPEG;
    config.frame_size = FRAMESIZE_QVGA;  // 320 x 240 input frame
    config.jpeg_quality = 14;
    config.fb_count = 1;
    config.fb_location = CAMERA_FB_IN_PSRAM;
    config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;

    const esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Camera initialization failed: %s (0x%x)",
                 esp_err_to_name(err), static_cast<unsigned>(err));
        return err;
    }

    sensor_t *sensor = esp_camera_sensor_get();
    if (sensor == nullptr) {
        ESP_LOGE(TAG, "Camera sensor handle is unavailable.");
        return ESP_FAIL;
    }

    ESP_LOGI(TAG, "Camera ready: %s, %dx%d JPEG",
             sensor->id.PID == 0 ? "sensor" : "sensor detected",
             320, 240);
    return ESP_OK;
}

static void run_person_detection()
{
    // Load once and keep the neural network resident. The ESP-DL component
    // packs the small quantized model into the application firmware.
    PedestrianDetect *detector =
        new (std::nothrow) PedestrianDetect(PedestrianDetect::PICO_S8_V1, false);

    if (detector == nullptr) {
        ESP_LOGE(TAG, "Could not allocate the pedestrian detector.");
        return;
    }

    ESP_LOGI(TAG, "On-device pedestrian AI is loaded.");
    ESP_LOGI(TAG, "Point the camera at a scene; results appear in the serial log.");

    while (true) {
        camera_fb_t *frame = esp_camera_fb_get();
        if (frame == nullptr) {
            ESP_LOGW(TAG, "Camera frame capture failed.");
            vTaskDelay(pdMS_TO_TICKS(500));
            continue;
        }

        if (frame->format != PIXFORMAT_JPEG) {
            ESP_LOGE(TAG, "Camera returned a non-JPEG frame; skipping.");
            esp_camera_fb_return(frame);
            vTaskDelay(pdMS_TO_TICKS(500));
            continue;
        }

        dl::image::jpeg_img_t jpeg = {
            .data = frame->buf,
            .data_len = frame->len
        };

        // Decode to RGB888 in RAM; model inference happens on the ESP32-S3.
        auto image = dl::image::sw_decode_jpeg(
            jpeg, dl::image::DL_IMAGE_PIX_TYPE_RGB888);

        // Return the camera buffer as soon as the independent decoded image
        // is ready, allowing the camera driver to reuse its buffer.
        esp_camera_fb_return(frame);

        if (image.data == nullptr) {
            ESP_LOGW(TAG, "JPEG decode failed; retrying.");
            vTaskDelay(pdMS_TO_TICKS(300));
            continue;
        }

        const int64_t start_us = esp_timer_get_time();
        auto &results = detector->run(image);
        const int64_t elapsed_ms = (esp_timer_get_time() - start_us) / 1000;

        if (results.empty()) {
            ESP_LOGI(TAG, "No person detected (inference %lld ms).",
                     static_cast<long long>(elapsed_ms));
        } else {
            for (const auto &result : results) {
                ESP_LOGI(TAG,
                         "PERSON score=%.3f box=(%d,%d)-(%d,%d) inference=%lld ms",
                         result.score,
                         result.box[0], result.box[1],
                         result.box[2], result.box[3],
                         static_cast<long long>(elapsed_ms));
            }
        }

        heap_caps_free(image.data);
        vTaskDelay(pdMS_TO_TICKS(150));
    }
}

} // namespace

extern "C" void app_main(void)
{
    ESP_LOGI(TAG, "Forge Vision local AI starting.");
    ESP_LOGI(TAG, "Privacy mode: no Wi-Fi, no image upload, no image saving.");

    ESP_ERROR_CHECK(initialize_camera());
    run_person_detection();
}
