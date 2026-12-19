/*
 * UniPark+ - ESP32-CAM Cong vao (Check-in Camera)
 *
 * Chi expose HTTP GET /capture -> tra ve 1 anh JPEG moi chup. UniPark+ Core (backend) la ben
 * CHU DONG goi endpoint nay khi nhan duoc su kien quet the RFID o cong vao (topic MQTT
 * unipark/gate/entry/rfid) - ESP32-CAM KHONG tu day anh len Core va KHONG tu quyet dinh
 * mo barrier, dung huong voi kien truc trong docs/stories/checkin-rfid-camera-ai-barrier.md.
 *
 * Sau khi nap sketch nay va lay duoc IP qua Serial Monitor, dien URL dang
 * "http://<ip-cua-board-nay>/capture" vao CameraConfig.ipCamera (cot moi) o backend, hoac vao
 * .env cua unipark-plus-core (ENTRY_CAMERA_CAPTURE_URL) de seeder tu dien.
 *
 * v2: den flash khong bat 100% nua (bi choa bien so) ma bat bang PWM o muc FLASH_DO_SANG (0..255).
 * Dung chung cho ca cam cong vao va cam cong ra. Muon thu muc khac ma khong nap lai:
 *   GET http://<ip>/capture?flash=40   (0 = tat flash, 255 = sang het nhu ban cu)
 */

#include "esp_camera.h"
#include <WiFi.h>
#include <WebServer.h>

// ===== Cau hinh chan camera - CHUAN AI-Thinker =====
#define PWDN_GPIO_NUM 32
#define RESET_GPIO_NUM -1
#define XCLK_GPIO_NUM 0
#define SIOD_GPIO_NUM 26
#define SIOC_GPIO_NUM 27
#define Y9_GPIO_NUM 35
#define Y8_GPIO_NUM 34
#define Y7_GPIO_NUM 39
#define Y6_GPIO_NUM 36
#define Y5_GPIO_NUM 21
#define Y4_GPIO_NUM 19
#define Y3_GPIO_NUM 18
#define Y2_GPIO_NUM 5
#define VSYNC_GPIO_NUM 25
#define HREF_GPIO_NUM 23
#define PCLK_GPIO_NUM 22
#define FLASH_LED_NUM 4 // Den Flash LED tro sang

// v2: do sang flash khi chup (0..255). 255 = 100% nhu ban cu. Van choa thi giam, toi qua thi tang.
const uint8_t FLASH_DO_SANG = 60;
const int FLASH_LEDC_KENH = 7; // kenh 7 -> timer 3, khong dung chung timer 0 (XCLK) cua camera

/** Bat den flash voi do sang 0..255 (0 = tat). */
void datDen(uint8_t doSang) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(FLASH_LED_NUM, doSang);
#else
  ledcWrite(FLASH_LEDC_KENH, doSang);
#endif
}

void khoiTaoDen() {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttachChannel(FLASH_LED_NUM, 5000, 8, FLASH_LEDC_KENH);
#else
  ledcSetup(FLASH_LEDC_KENH, 5000, 8);
  ledcAttachPin(FLASH_LED_NUM, FLASH_LEDC_KENH);
#endif
  datDen(0);
}

// ===== Cau hinh mang that - CAN CHINH DUNG WiFi that =====
const char *ssid = "PPH";
const char *password = "14112004";

WebServer server(80);

void capNhatCauHinhCamera(camera_config_t &config) {
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;

  if (psramFound()) {
    config.frame_size = FRAMESIZE_SVGA; // 800x600 - net doc ro bien so
    config.jpeg_quality = 10;           // do nen vua phai
    config.fb_count = 2;
    config.grab_mode = CAMERA_GRAB_LATEST; // lay khung hinh moi nhat
  } else {
    config.frame_size = FRAMESIZE_VGA;
    config.jpeg_quality = 12;
    config.fb_count = 1;
  }
}

bool khoiTaoCamera() {
  camera_config_t config = {};
  capNhatCauHinhCamera(config);

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Khoi tao camera that bai, ma loi: 0x%x\n", err);
    return false;
  }
  Serial.println("Camera da san sang.");
  return true;
}

void ketNoiWifi() {
  Serial.print("Dang ket noi WiFi: ");
  Serial.println(ssid);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("WiFi da ket noi, IP: ");
  Serial.println(WiFi.localIP());
  Serial.print("Dung URL sau lam CameraConfig.ipCamera: http://");
  Serial.print(WiFi.localIP());
  Serial.println("/capture");
}

void xuLyYeuCauChup() {
  Serial.println(">>> Nhan duoc yeu cau chup anh qua /capture");

  // Bat den Flash tro sang o muc vua phai (co the doi tam bang ?flash=0..255)
  int doSang = FLASH_DO_SANG;
  if (server.hasArg("flash")) doSang = constrain(server.arg("flash").toInt(), 0, 255);
  datDen((uint8_t)doSang);
  delay(150); // cho cam bien dieu chinh do sang (AWB/AE)

  // Xa 1 khung hinh cu trong dem RAM de tranh bi dinh tam anh cu
  camera_fb_t *fbCu = esp_camera_fb_get();
  if (fbCu) esp_camera_fb_return(fbCu);

  // Chup tam anh that
  camera_fb_t *fb = esp_camera_fb_get();
  datDen(0); // tat den Flash ngay sau khi chup

  if (!fb) {
    Serial.println("Chup anh that bai");
    server.send(500, "text/plain", "Chup anh that bai");
    return;
  }

  server.setContentLength(fb->len);
  server.send(200, "image/jpeg", "");
  WiFiClient client = server.client();
  client.write(fb->buf, fb->len);

  esp_camera_fb_return(fb);
  Serial.print("Da tra anh JPEG ve (");
  Serial.print(fb->len);
  Serial.println(" bytes).");
}

void xuLyKhongTimThayRoute() {
  server.send(404, "text/plain", "Khong tim thay route. Dung GET /capture.");
}

void setup() {
  Serial.begin(115200);
  Serial.println("UniPark+ ESP32-CAM Cong vao/ra v2 (flash PWM) bat dau");

  ketNoiWifi();

  if (!khoiTaoCamera()) {
    Serial.println("CANH BAO: camera khoi tao that bai, /capture se luon tra loi 500.");
  }
  khoiTaoDen(); // sau camera de camera giu kenh LEDC 0 cho XCLK

  server.on("/capture", HTTP_GET, xuLyYeuCauChup);
  server.onNotFound(xuLyKhongTimThayRoute);
  server.begin();
  Serial.println("HTTP server da san sang tren port 80.");
}

void loop() {
  server.handleClient();
}
