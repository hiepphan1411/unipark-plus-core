/*
 * UniPark+ - ESP32-CAM Giam sat trat tu dau xe (v2)
 *
 * v2 (13/12/2026): anh UXGA bi toi (do sang ~25/255 trong khi SVGA ~70) vi chi bo 2 khung sau khi
 * doi kich thuoc, cam bien OV2640 chua kip tu can phoi sang -> AI khong doc duoc bien so. Gio bo
 * khung toi thieu UXGA_ON_DINH_MS (toi da UXGA_KHUNG_TOI_DA khung) truoc khi lay anh UXGA. Neu anh UXGA
 * van toi (< UXGA_NGUONG_TOI) thi bat flash NHE (PWM FLASH_NHE/255, khong loa bien so) roi chup lai.
 * Den flash chuyen sang PWM kenh LEDC rieng (FLASH_LEDC_KENH) - camera dung kenh 0 cho XCLK.
 *
 * Gan phia SAU hang dau (nhin vao duoi xe -> doc duoc bien so), cao 2.5-3.5 m, nhin doc xuong.
 * Board KHONG tu do goc lech - chi chup anh va bao "co chuyen dong". Moi xu ly (khu phoi canh,
 * tach xe, do goc, theo doi, tru diem) chay o UniPark+ Core + AI service (xem plant.md).
 *
 * HTTP (esp_http_server, 2 server rieng de stream khong chan /capture):
 *   GET http://<ip>/capture?size=svga|uxga&flash=0|1  -> 1 anh JPEG
 *        svga (800x600) cho moi lan phan tich; uxga (1600x1200) khi can doc bien so xe vi pham
 *   GET http://<ip>/status                            -> JSON (RSSI, uptime, PSRAM, do sang)
 *   GET http://<ip>:81/stream                         -> MJPEG xem truc tiep luc hieu chinh
 *
 * MQTT (topic theo CAMERA_CODE - phai trung "Ma camera" khai tren web > Cau hinh camera):
 *   publish  unipark/surveillance/<CODE>/motion     {"ratio":0.08}   khi khung hinh thay doi
 *   publish  unipark/surveillance/<CODE>/heartbeat  {"rssi":-60,"uptime":123}  moi 30 giay
 *   publish  unipark/surveillance/<CODE>/status     {"online":true}  (retained; LWT = false)
 *   subscribe unipark/surveillance/<CODE>/cmd       {"flash":true} | {"motionThreshold":0.05} | {"reboot":true}
 *
 * Phat hien chuyen dong tren board chi de Core biet "nen chup ngay" (xe vua vao/ra) - tiet kiem
 * bang thong so voi chup day dac lien tuc. Core van tu chup dinh ky ke ca khi khong co chuyen dong.
 *
 * Can thu vien: PubSubClient (Nick O'Leary). Board: "AI Thinker ESP32-CAM", PSRAM: Enabled.
 * Sau khi nap: web > Cau hinh camera > them camera vai tro "Giam sat", Ma camera = CAMERA_CODE,
 * URL chup = http://<ip>/capture, URL stream = http://<ip>:81/stream.
 */

#include "esp_camera.h"
#include "esp_http_server.h"
#include "img_converters.h"
#include <PubSubClient.h>
#include <WiFi.h>

// ===== CAN CHINH =====
const char *ssid = "PPH";
const char *password = "14112004";
// Mosquitto - user/pass phai khop MQTT_BROKER_URL trong .env cua backend
const char *mqttServer = "unipark-plus.duckdns.org";
const int mqttPort = 1883;
const char *mqttUser = "unipark";
const char *mqttPass = "UniparkMqttDLg4kT9v08CPktVqsTwr";
// Trung voi "Ma camera" tren web (backend tim vung giam sat theo ma nay)
#define CAMERA_CODE "CAM-GS-01"

// Huong lap: camera lap nguoc thi bat LAT_DOC
#define LAT_DOC 0
#define LAT_NGANG 0

// Ty le diem anh thay doi de coi la co chuyen dong (0..1) - doi tu web qua lenh motionThreshold
float nguongChuyenDong = 0.04;
const unsigned long CHU_KY_DO_CHUYEN_DONG_MS = 1000;
const unsigned long KHOANG_CACH_BAO_CHUYEN_DONG_MS = 3000;
const unsigned long CHU_KY_HEARTBEAT_MS = 30000;
const unsigned long CHU_KY_THU_LAI_MQTT_MS = 5000;
const uint32_t STREAM_NGHI_MS = 80;

// ===== Chan camera - CHUAN AI-Thinker =====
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
#define FLASH_LED_NUM 4

#define PART_BOUNDARY "unipark-gs-frame"
static const char *STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char *STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char *STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

const String TOPIC_GOC = String("unipark/surveillance/") + CAMERA_CODE;
const String TOPIC_MOTION = TOPIC_GOC + "/motion";
const String TOPIC_HEARTBEAT = TOPIC_GOC + "/heartbeat";
const String TOPIC_STATUS = TOPIC_GOC + "/status";
const String TOPIC_CMD = TOPIC_GOC + "/cmd";

WiFiClient espClient;
PubSubClient mqttClient(espClient);
httpd_handle_t captureServer = NULL;
httpd_handle_t streamServer = NULL;

// Camera dung chung cho 3 noi (HTTP capture, stream, do chuyen dong) - phai xep hang
SemaphoreHandle_t khoaCamera;
bool flashLuonBat = false; // che do ban dem do Core bat qua lenh
float doSangGanNhat = 0;

// Anh xam thu nho 50x38 de so chuyen dong (giai ma JPEG o ty le 1/8 roi gop 2x2)
const int NHO_W = 50;
const int NHO_H = 38;
uint8_t nenXam[NHO_W * NHO_H];
bool coNen = false;
unsigned long lanBaoChuyenDongCuoi = 0;

// ------------------------------------------------------------------ camera

bool khoiTaoCamera() {
  camera_config_t config = {};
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

  if (!psramFound()) {
    Serial.println("LOI: board khong co PSRAM - giam sat can PSRAM de chup UXGA");
    return false;
  }
  // Khoi tao o UXGA de cap du bo dem cho anh lon nhat, sau do ha xuong SVGA cho chup thuong
  config.frame_size = FRAMESIZE_UXGA;
  config.jpeg_quality = 10;
  config.fb_count = 2;
  config.grab_mode = CAMERA_GRAB_LATEST;
  config.fb_location = CAMERA_FB_IN_PSRAM;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Khoi tao camera that bai, ma loi: 0x%x\n", err);
    return false;
  }
  sensor_t *s = esp_camera_sensor_get();
  s->set_vflip(s, LAT_DOC);
  s->set_hmirror(s, LAT_NGANG);
  s->set_whitebal(s, 1);
  s->set_exposure_ctrl(s, 1);
  s->set_gain_ctrl(s, 1);
  s->set_framesize(s, FRAMESIZE_SVGA);
  Serial.println("Camera san sang (UXGA/SVGA)");
  return true;
}

// v2: thoi gian cho cam bien on dinh phoi sang sau khi doi sang UXGA (gateway timeout 5 s)
const unsigned long UXGA_ON_DINH_MS = 900;
const int UXGA_KHUNG_TOI_DA = 40;
// Anh UXGA toi hon muc nay (0..1) thi bat flash nhe va chup lai
const float UXGA_NGUONG_TOI = 0.18f;
const uint8_t FLASH_NHE = 40;          // do sang flash nhe (0..255)
const unsigned long FLASH_NHE_CHO_MS = 450;
const int FLASH_LEDC_KENH = 7;         // kenh 7 -> timer 3, khong dung chung timer 0 cua camera

/** Bat den flash voi do sang 0..255 (0 = tat, 255 = sang het). */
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

/** Do sang trung binh (0..1) cua 1 anh JPEG, giai ma o ty le 1/8 va lay mau thua. */
float doSangAnh(camera_fb_t *fb) {
  const int w = fb->width / 8;
  const int h = fb->height / 8;
  uint8_t *rgb = (uint8_t *)ps_malloc(w * h * 2);
  if (!rgb) return -1;
  if (!jpg2rgb565(fb->buf, fb->len, rgb, JPG_SCALE_8X)) {
    free(rgb);
    return -1;
  }
  uint32_t tong = 0, dem = 0;
  for (int y = 0; y < h; y += 2) {
    for (int x = 0; x < w; x += 2) {
      uint16_t p = (rgb[(y * w + x) * 2] << 8) | rgb[(y * w + x) * 2 + 1];
      uint8_t r = (p >> 11) << 3, g = ((p >> 5) & 0x3F) << 2, b = (p & 0x1F) << 3;
      tong += (r * 30 + g * 59 + b * 11) / 100;
      dem++;
    }
  }
  free(rgb);
  return dem ? (float)tong / dem / 255.0f : -1;
}

// Bo khung hinh cu trong bo dem (chup ngay sau khi doi kich thuoc / bat flash se ra anh cu)
void boKhungCu(int soKhung) {
  for (int i = 0; i < soKhung; i++) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (fb) esp_camera_fb_return(fb);
  }
}

/** Chup 1 anh theo kich thuoc yeu cau. Nguoi goi phai giu khoaCamera va tra fb sau khi dung. */
camera_fb_t *chupAnh(bool uxga, bool flash, unsigned long choUxgaMs) {
  sensor_t *s = esp_camera_sensor_get();
  bool batDen = flash || flashLuonBat;
  if (batDen) {
    datDen(255);
    delay(120); // cho cam bien tu can sang lai
  }
  if (uxga) {
    s->set_framesize(s, FRAMESIZE_UXGA);
    // Cho cam bien tu can phoi sang o UXGA: bo khung den khi du thoi gian (hoac du so khung toi da)
    unsigned long batDau = millis();
    for (int i = 0; i < UXGA_KHUNG_TOI_DA && millis() - batDau < choUxgaMs; i++) {
      boKhungCu(1);
    }
  } else {
    boKhungCu(1);
  }
  camera_fb_t *fb = esp_camera_fb_get();
  // v2: anh UXGA van toi -> bat flash nhe roi chup lai (chi khi khong yeu cau flash day du)
  if (uxga && fb && !batDen) {
    float doSang = doSangAnh(fb);
    Serial.printf("UXGA do sang %.2f\n", doSang);
    if (doSang >= 0 && doSang < UXGA_NGUONG_TOI) {
      esp_camera_fb_return(fb);
      datDen(FLASH_NHE);
      unsigned long batDau = millis();
      while (millis() - batDau < FLASH_NHE_CHO_MS) boKhungCu(1);
      fb = esp_camera_fb_get();
      datDen(0);
      Serial.println("UXGA chup lai voi flash nhe");
    }
  }
  if (uxga) s->set_framesize(s, FRAMESIZE_SVGA);
  if (batDen && !flashLuonBat) datDen(0);
  return fb;
}

// ------------------------------------------------------------------ HTTP

void themHeaderChung(httpd_req_t *req) {
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
}

bool docThamSo(httpd_req_t *req, const char *ten, char *giaTri, size_t doDai) {
  char query[96];
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) != ESP_OK) return false;
  return httpd_query_key_value(query, ten, giaTri, doDai) == ESP_OK;
}

esp_err_t xuLyCapture(httpd_req_t *req) {
  char size[8] = "svga";
  char flash[4] = "0";
  docThamSo(req, "size", size, sizeof(size));
  docThamSo(req, "flash", flash, sizeof(flash));
  bool uxga = strcmp(size, "uxga") == 0;
  // v2: ?wait=<ms> de thu thoi gian cho on dinh UXGA ma khong can nap lai (gioi han 3000 ms)
  char wait[8] = "";
  unsigned long choUxgaMs = UXGA_ON_DINH_MS;
  if (docThamSo(req, "wait", wait, sizeof(wait))) choUxgaMs = min(3000UL, (unsigned long)atol(wait));

  if (xSemaphoreTake(khoaCamera, pdMS_TO_TICKS(5000)) != pdTRUE) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Camera ban");
    return ESP_FAIL;
  }
  camera_fb_t *fb = chupAnh(uxga, flash[0] == '1', choUxgaMs);
  if (!fb) {
    xSemaphoreGive(khoaCamera);
    Serial.println("Chup anh that bai");
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  themHeaderChung(req);
  httpd_resp_set_type(req, "image/jpeg");
  esp_err_t res = httpd_resp_send(req, (const char *)fb->buf, fb->len);
  Serial.printf("/capture %s %u bytes\n", uxga ? "UXGA" : "SVGA", fb->len);
  esp_camera_fb_return(fb);
  xSemaphoreGive(khoaCamera);
  return res;
}

esp_err_t xuLyStatus(httpd_req_t *req) {
  char json[200];
  snprintf(json, sizeof(json),
           "{\"camera\":\"%s\",\"rssi\":%d,\"uptime\":%lu,\"psramFree\":%u,\"brightness\":%.2f,"
           "\"motionThreshold\":%.3f,\"flash\":%s}",
           CAMERA_CODE, WiFi.RSSI(), millis() / 1000, ESP.getFreePsram(), doSangGanNhat,
           nguongChuyenDong, flashLuonBat ? "true" : "false");
  themHeaderChung(req);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_send(req, json, HTTPD_RESP_USE_STRLEN);
}

esp_err_t xuLyStream(httpd_req_t *req) {
  themHeaderChung(req);
  esp_err_t res = httpd_resp_set_type(req, STREAM_CONTENT_TYPE);
  if (res != ESP_OK) return res;
  char header[64];
  while (true) {
    if (xSemaphoreTake(khoaCamera, pdMS_TO_TICKS(2000)) != pdTRUE) continue;
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) {
      xSemaphoreGive(khoaCamera);
      res = ESP_FAIL;
      break;
    }
    size_t len = snprintf(header, sizeof(header), STREAM_PART, fb->len);
    res = httpd_resp_send_chunk(req, STREAM_BOUNDARY, strlen(STREAM_BOUNDARY));
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, header, len);
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, (const char *)fb->buf, fb->len);
    esp_camera_fb_return(fb);
    xSemaphoreGive(khoaCamera);
    if (res != ESP_OK) break;
    vTaskDelay(pdMS_TO_TICKS(STREAM_NGHI_MS));
  }
  return res;
}

esp_err_t xuLyTrangChu(httpd_req_t *req) {
  themHeaderChung(req);
  httpd_resp_set_type(req, "text/plain; charset=utf-8");
  const char *noiDung = "UniPark+ ESP32-CAM giam sat dau xe (" CAMERA_CODE ")\n"
                        "  GET /capture?size=svga|uxga&flash=0|1\n"
                        "  GET /status\n"
                        "  GET :81/stream\n";
  return httpd_resp_send(req, noiDung, HTTPD_RESP_USE_STRLEN);
}

void khoiDongServer() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = 80;
  httpd_uri_t captureUri = {"/capture", HTTP_GET, xuLyCapture, NULL};
  httpd_uri_t statusUri = {"/status", HTTP_GET, xuLyStatus, NULL};
  httpd_uri_t trangChuUri = {"/", HTTP_GET, xuLyTrangChu, NULL};
  if (httpd_start(&captureServer, &config) == ESP_OK) {
    httpd_register_uri_handler(captureServer, &captureUri);
    httpd_register_uri_handler(captureServer, &statusUri);
    httpd_register_uri_handler(captureServer, &trangChuUri);
  }
  config.server_port = 81;
  config.ctrl_port += 1;
  httpd_uri_t streamUri = {"/stream", HTTP_GET, xuLyStream, NULL};
  if (httpd_start(&streamServer, &config) == ESP_OK) {
    httpd_register_uri_handler(streamServer, &streamUri);
  }
}

// ------------------------------------------------------------------ chuyen dong

/** Giai ma anh SVGA o ty le 1/8 (100x75), gop 2x2 thanh anh xam 50x38. */
bool layAnhXamNho(uint8_t *ra) {
  if (xSemaphoreTake(khoaCamera, pdMS_TO_TICKS(500)) != pdTRUE) return false;
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    xSemaphoreGive(khoaCamera);
    return false;
  }
  const int w = fb->width / 8;
  const int h = fb->height / 8;
  uint8_t *rgb = (uint8_t *)ps_malloc(w * h * 2);
  bool ok = rgb && jpg2rgb565(fb->buf, fb->len, rgb, JPG_SCALE_8X);
  esp_camera_fb_return(fb);
  xSemaphoreGive(khoaCamera);
  if (!ok) {
    if (rgb) free(rgb);
    return false;
  }
  uint32_t tong = 0;
  for (int y = 0; y < NHO_H; y++) {
    for (int x = 0; x < NHO_W; x++) {
      uint32_t s = 0;
      for (int dy = 0; dy < 2; dy++) {
        for (int dx = 0; dx < 2; dx++) {
          int sx = min(x * 2 + dx, w - 1);
          int sy = min(y * 2 + dy, h - 1);
          // RGB565 big-endian trong bo dem cua esp32-camera
          uint16_t p = (rgb[(sy * w + sx) * 2] << 8) | rgb[(sy * w + sx) * 2 + 1];
          uint8_t r = (p >> 11) << 3, g = ((p >> 5) & 0x3F) << 2, b = (p & 0x1F) << 3;
          s += (r * 30 + g * 59 + b * 11) / 100;
        }
      }
      ra[y * NHO_W + x] = s / 4;
      tong += s / 4;
    }
  }
  free(rgb);
  doSangGanNhat = (float)tong / (NHO_W * NHO_H) / 255.0f;
  return true;
}

void kiemTraChuyenDong() {
  static unsigned long lanDoCuoi = 0;
  if (millis() - lanDoCuoi < CHU_KY_DO_CHUYEN_DONG_MS) return;
  lanDoCuoi = millis();

  uint8_t hienTai[NHO_W * NHO_H];
  if (!layAnhXamNho(hienTai)) return;
  if (!coNen) {
    memcpy(nenXam, hienTai, sizeof(nenXam));
    coNen = true;
    return;
  }
  int thayDoi = 0;
  for (int i = 0; i < NHO_W * NHO_H; i++) {
    if (abs((int)hienTai[i] - (int)nenXam[i]) > 25) thayDoi++;
    // Nen cap nhat cham: xe dau yen lau se dan thanh nen, khong bao chuyen dong mai
    nenXam[i] = (nenXam[i] * 15 + hienTai[i]) / 16;
  }
  float tyLe = (float)thayDoi / (NHO_W * NHO_H);
  if (tyLe >= nguongChuyenDong && millis() - lanBaoChuyenDongCuoi > KHOANG_CACH_BAO_CHUYEN_DONG_MS) {
    lanBaoChuyenDongCuoi = millis();
    if (mqttClient.connected()) {
      char json[48];
      snprintf(json, sizeof(json), "{\"ratio\":%.3f}", tyLe);
      mqttClient.publish(TOPIC_MOTION.c_str(), json);
    }
    Serial.printf("Chuyen dong %.1f%%\n", tyLe * 100);
  }
}

// ------------------------------------------------------------------ MQTT

// Tin lenh ngan, khong can ArduinoJson: tim khoa trong chuoi
bool coKhoa(const String &s, const char *khoa) { return s.indexOf(khoa) >= 0; }

void nhanLenh(char *topic, byte *payload, unsigned int len) {
  String s;
  for (unsigned int i = 0; i < len; i++) s += (char)payload[i];
  Serial.print("Lenh: ");
  Serial.println(s);
  if (coKhoa(s, "\"flash\":true")) {
    flashLuonBat = true;
    datDen(255);
  } else if (coKhoa(s, "\"flash\":false")) {
    flashLuonBat = false;
    datDen(0);
  }
  int vt = s.indexOf("\"motionThreshold\":");
  if (vt >= 0) {
    float v = s.substring(vt + 18).toFloat();
    if (v > 0 && v < 1) nguongChuyenDong = v;
  }
  if (coKhoa(s, "\"reboot\":true")) {
    delay(200);
    ESP.restart();
  }
}

void dambaoMqtt() {
  static unsigned long lanThuCuoi = 0;
  if (mqttClient.connected() || WiFi.status() != WL_CONNECTED) return;
  if (millis() - lanThuCuoi < CHU_KY_THU_LAI_MQTT_MS) return;
  lanThuCuoi = millis();
  String clientId = String("unipark-gs-") + CAMERA_CODE + "-" + String(random(0xffff), HEX);
  // LWT: rot mang thi broker tu bao offline cho Core
  if (mqttClient.connect(clientId.c_str(), mqttUser, mqttPass, TOPIC_STATUS.c_str(), 1, true,
                         "{\"online\":false}")) {
    mqttClient.publish(TOPIC_STATUS.c_str(), "{\"online\":true}", true);
    mqttClient.subscribe(TOPIC_CMD.c_str());
    Serial.println("MQTT da ket noi");
  } else {
    Serial.printf("MQTT that bai rc=%d\n", mqttClient.state());
  }
}

void guiHeartbeat() {
  static unsigned long lanGuiCuoi = 0;
  if (!mqttClient.connected() || millis() - lanGuiCuoi < CHU_KY_HEARTBEAT_MS) return;
  lanGuiCuoi = millis();
  char json[80];
  snprintf(json, sizeof(json), "{\"rssi\":%d,\"uptime\":%lu,\"brightness\":%.2f}", WiFi.RSSI(),
           millis() / 1000, doSangGanNhat);
  mqttClient.publish(TOPIC_HEARTBEAT.c_str(), json);
}

// ------------------------------------------------------------------ setup / loop

void ketNoiWifi() {
  Serial.print("Dang ket noi WiFi: ");
  Serial.println(ssid);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("WiFi da ket noi, IP: ");
  Serial.println(WiFi.localIP());
  Serial.println("Khai tren web > Cau hinh camera (vai tro Giam sat, ma " CAMERA_CODE "):");
  Serial.print("  URL chup   : http://");
  Serial.print(WiFi.localIP());
  Serial.println("/capture");
  Serial.print("  URL stream : http://");
  Serial.print(WiFi.localIP());
  Serial.println(":81/stream");
}

void setup() {
  Serial.begin(115200);
  Serial.println("UniPark+ ESP32-CAM giam sat dau xe v2");
  khoiTaoDen();
  khoaCamera = xSemaphoreCreateMutex();

  if (!khoiTaoCamera()) {
    Serial.println("CANH BAO: camera loi, /capture se tra 500.");
  }
  ketNoiWifi();
  khoiDongServer();
  mqttClient.setServer(mqttServer, mqttPort);
  mqttClient.setCallback(nhanLenh);
  mqttClient.setBufferSize(256);
  Serial.println("San sang: port 80 (/capture, /status), port 81 (/stream)");
}

void loop() {
  static unsigned long lanKiemTraWifi = 0;
  if (millis() - lanKiemTraWifi > 10000) {
    lanKiemTraWifi = millis();
    if (WiFi.status() != WL_CONNECTED) WiFi.reconnect();
  }
  dambaoMqtt();
  mqttClient.loop();
  kiemTraChuyenDong();
  guiHeartbeat();
  delay(20);
}
