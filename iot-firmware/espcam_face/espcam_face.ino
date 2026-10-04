/*
 * UniPark+ - ESP32-CAM Khuon mat (luong khach vang lai)
 *
 * 1 board dung chung cho ca luot vao va luot ra (dat truoc cho dung khach). Expose 2 cong HTTP:
 *   - GET http://<ip>/capture      -> 1 anh JPEG moi chup. UniPark+ Core goi lien tuc (~0.7s/lan)
 *                                    trong buoc FACE cho toi khi AI service thay khuon mat dat chat
 *                                    luong (vao) hoac khop khuon mat luc vao (ra).
 *   - GET http://<ip>:81/stream    -> MJPEG xem truc tiep tren man "Khach vang lai" cua web.
 * Board KHONG tu nhan dien gi - moi xu ly khuon mat chay o AI service (cuc bo, OpenCV).
 *
 * Sau khi nap va lay IP qua Serial Monitor: vao web > Khach vang lai (hoac Cau hinh camera), loai
 * "Khuon mat", dien URL chup = http://<ip>/capture, URL stream = http://<ip>:81/stream.
 *
 * Dung 2 HTTP server rieng (esp_http_server) de stream chay lien tuc khong chan /capture - dung
 * WebServer cua Arduino thi 1 client xem stream la /capture bi treo.
 */

#include "esp_camera.h"
#include "esp_http_server.h"
#include <WiFi.h>

// ===== Cau hinh mang that - CAN CHINH DUNG WiFi that =====
const char *ssid = "LUMIERE COFFEE 1";
const char *password = "Camonquykhach";

// ===== Huong lap camera - doi neu hinh bi nguoc/lat =====
#define LAT_DOC 0   // 1 = lat doc (camera lap nguoc)
#define LAT_NGANG 1 // 1 = lat ngang - de khach nhin vao thay nhu soi guong, de can chinh mat

// Nghi giua 2 khung hinh stream - giam tai WiFi, du muot de khach can chinh tu the
const uint32_t STREAM_NGHI_MS = 60;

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
#define FLASH_LED_NUM 4

#define PART_BOUNDARY "unipark-face-frame"
static const char *STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char *STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char *STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

httpd_handle_t captureServer = NULL;
httpd_handle_t streamServer = NULL;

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

  if (psramFound()) {
    // VGA 640x480: mat dung cach camera ~50cm rong ~150px, du cho YuNet/SFace (can >= 80px)
    // ma van nhe de vua stream vua chup
    config.frame_size = FRAMESIZE_VGA;
    config.jpeg_quality = 10;
    config.fb_count = 2; // 2 bo dem: stream va /capture lay khung hinh song song duoc
    config.grab_mode = CAMERA_GRAB_LATEST;
    config.fb_location = CAMERA_FB_IN_PSRAM;
  } else {
    config.frame_size = FRAMESIZE_QVGA;
    config.jpeg_quality = 12;
    config.fb_count = 1;
    config.fb_location = CAMERA_FB_IN_DRAM;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Khoi tao camera that bai, ma loi: 0x%x\n", err);
    return false;
  }

  sensor_t *sensor = esp_camera_sensor_get();
  sensor->set_vflip(sensor, LAT_DOC);
  sensor->set_hmirror(sensor, LAT_NGANG);
  // Tu can sang/can trang - mat nguoi duoc chieu sang khong deu o cong
  sensor->set_whitebal(sensor, 1);
  sensor->set_exposure_ctrl(sensor, 1);
  sensor->set_gain_ctrl(sensor, 1);
  Serial.printf("Camera san sang (PSRAM: %s)\n", psramFound() ? "co" : "khong");
  return true;
}

void themHeaderChung(httpd_req_t *req) {
  // Web (localhost:5173) va Core goi thang board - can CORS, va khong cho trinh duyet cache anh cu
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
}

esp_err_t xuLyCapture(httpd_req_t *req) {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("Chup anh that bai");
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  themHeaderChung(req);
  httpd_resp_set_type(req, "image/jpeg");
  esp_err_t res = httpd_resp_send(req, (const char *)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return res;
}

esp_err_t xuLyStream(httpd_req_t *req) {
  themHeaderChung(req);
  esp_err_t res = httpd_resp_set_type(req, STREAM_CONTENT_TYPE);
  if (res != ESP_OK) return res;

  Serial.println("Client bat dau xem stream");
  char header[64];
  while (true) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println("Stream: lay khung hinh that bai");
      res = ESP_FAIL;
      break;
    }
    size_t len = snprintf(header, sizeof(header), STREAM_PART, fb->len);
    res = httpd_resp_send_chunk(req, STREAM_BOUNDARY, strlen(STREAM_BOUNDARY));
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, header, len);
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, (const char *)fb->buf, fb->len);
    esp_camera_fb_return(fb);
    if (res != ESP_OK) break; // trinh duyet dong tab / chuyen man
    vTaskDelay(pdMS_TO_TICKS(STREAM_NGHI_MS));
  }
  Serial.println("Client ngung xem stream");
  return res;
}

esp_err_t xuLyTrangChu(httpd_req_t *req) {
  themHeaderChung(req);
  httpd_resp_set_type(req, "text/plain; charset=utf-8");
  const char *noiDung =
      "UniPark+ ESP32-CAM khuon mat\n"
      "  GET /capture      -> anh JPEG\n"
      "  GET :81/stream    -> MJPEG xem truc tiep\n";
  return httpd_resp_send(req, noiDung, HTTPD_RESP_USE_STRLEN);
}

void khoiDongServer() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = 80;

  httpd_uri_t captureUri = {"/capture", HTTP_GET, xuLyCapture, NULL};
  httpd_uri_t trangChuUri = {"/", HTTP_GET, xuLyTrangChu, NULL};
  if (httpd_start(&captureServer, &config) == ESP_OK) {
    httpd_register_uri_handler(captureServer, &captureUri);
    httpd_register_uri_handler(captureServer, &trangChuUri);
  }

  // Server thu 2 cho stream: phai khac ca server_port lan ctrl_port
  config.server_port = 81;
  config.ctrl_port += 1;
  httpd_uri_t streamUri = {"/stream", HTTP_GET, xuLyStream, NULL};
  if (httpd_start(&streamServer, &config) == ESP_OK) {
    httpd_register_uri_handler(streamServer, &streamUri);
  }
}

void ketNoiWifi() {
  Serial.print("Dang ket noi WiFi: ");
  Serial.println(ssid);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // tat tiet kiem dien WiFi - stream khong bi giat
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("WiFi da ket noi, IP: ");
  Serial.println(WiFi.localIP());
  Serial.println("Dien vao web (Khach vang lai > Camera khuon mat):");
  Serial.print("  URL chup   : http://");
  Serial.print(WiFi.localIP());
  Serial.println("/capture");
  Serial.print("  URL stream : http://");
  Serial.print(WiFi.localIP());
  Serial.println(":81/stream");
}

void setup() {
  Serial.begin(115200);
  Serial.println("UniPark+ ESP32-CAM khuon mat bat dau");
  pinMode(FLASH_LED_NUM, OUTPUT);
  digitalWrite(FLASH_LED_NUM, LOW); // den flash chieu thang vao mat gay choi - de tat

  if (!khoiTaoCamera()) {
    Serial.println("CANH BAO: camera khoi tao that bai, /capture va /stream se loi.");
  }
  ketNoiWifi();
  khoiDongServer();
  Serial.println("HTTP server san sang: port 80 (/capture), port 81 (/stream).");
}

void loop() {
  // esp_http_server chay trong task rieng - loop chi theo doi WiFi
  static unsigned long lanKiemTraCuoi = 0;
  if (millis() - lanKiemTraCuoi > 10000) {
    lanKiemTraCuoi = millis();
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println("Mat WiFi - dang ket noi lai...");
      WiFi.reconnect();
    }
  }
  delay(100);
}
