import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamily } from 'node:net';

// Postgres (Neon) và Redis Cloud trả cả IPv4 lẫn IPv6. Trên mạng IPv6 chập chờn, cơ chế
// "happy eyeballs" của Node bỏ mỗi địa chỉ sau 250ms nên cả lượt kết nối lỗi ETIMEDOUT
// -> login treo ~20s rồi 500. Ép IPv4 và thử tuần tự để kết nối ổn định trên mọi máy dev
// Phải import đầu tiên, trước khi mở bất kỳ kết nối nào
setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamily(false);
