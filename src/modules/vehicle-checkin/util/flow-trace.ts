/**
 * Các bước của 1 lượt vào/ra bãi. Service báo từng bước qua FlowTrace (tuỳ chọn) - cổng thật
 * gửi lên /ws/gate-monitor, trang test luồng của dev gửi lên /ws/dev-flow để vẽ tiến trình + log
 * theo thời gian thực. CARD và BARRIER chỉ cổng thật mới có (trang dev không quẹt thẻ, không có
 * barrier vật lý).
 */
export type ParkingFlowStep =
  | 'CARD'
  // Khách vãng lai: chụp + nhận diện / xác minh khuôn mặt
  | 'FACE'
  | 'AI'
  | 'MATCH'
  | 'SESSION'
  | 'PRICING'
  | 'PACKAGE'
  | 'PAYMENT'
  | 'SAVE'
  | 'REPUTATION'
  | 'NOTIFY'
  | 'BARRIER';

export type FlowTraceLevel = 'info' | 'success' | 'warn' | 'error';

export type FlowTrace = (
  step: ParkingFlowStep,
  message: string,
  level?: FlowTraceLevel,
  data?: Record<string, unknown>,
) => void;
