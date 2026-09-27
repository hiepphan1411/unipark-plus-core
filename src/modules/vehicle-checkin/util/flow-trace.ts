/**
 * Các bước của 1 lượt vào/ra bãi. Service báo từng bước qua FlowTrace (tuỳ chọn) - cổng thật
 * không truyền, trang test luồng của dev truyền vào để vẽ tiến trình + log theo thời gian thực.
 */
export type ParkingFlowStep =
  | 'AI'
  | 'MATCH'
  | 'SESSION'
  | 'PRICING'
  | 'PACKAGE'
  | 'PAYMENT'
  | 'SAVE'
  | 'REPUTATION'
  | 'NOTIFY';

export type FlowTraceLevel = 'info' | 'success' | 'warn' | 'error';

export type FlowTrace = (
  step: ParkingFlowStep,
  message: string,
  level?: FlowTraceLevel,
  data?: Record<string, unknown>,
) => void;
