import { isPrivateIpv4, toReachableCameraUrl } from './camera-url.util';

describe('camera-url.util', () => {
  const proxy = 'https://abc.ngrok-free.dev/cam/';

  it('nhận diện đúng dải IP LAN', () => {
    expect(isPrivateIpv4('192.168.43.242')).toBe(true);
    expect(isPrivateIpv4('10.0.0.5')).toBe(true);
    expect(isPrivateIpv4('172.20.10.4')).toBe(true);
    expect(isPrivateIpv4('172.32.0.1')).toBe(false);
    expect(isPrivateIpv4('8.8.8.8')).toBe(false);
  });

  it('không có gateway thì chỉ thêm scheme', () => {
    expect(toReachableCameraUrl('192.168.1.5/capture')).toBe(
      'http://192.168.1.5/capture',
    );
    expect(toReachableCameraUrl('http://192.168.1.5/capture', '')).toBe(
      'http://192.168.1.5/capture',
    );
  });

  it('đổi URL IP LAN sang gateway, giữ port + path + query', () => {
    expect(toReachableCameraUrl('http://192.168.43.242/capture', proxy)).toBe(
      'https://abc.ngrok-free.dev/cam/192.168.43.242/capture',
    );
    expect(
      toReachableCameraUrl('192.168.43.50:81/stream?q=1', proxy),
    ).toBe('https://abc.ngrok-free.dev/cam/192.168.43.50:81/stream?q=1');
  });

  it('URL công khai giữ nguyên', () => {
    expect(
      toReachableCameraUrl('https://x.trycloudflare.com/capture', proxy),
    ).toBe('https://x.trycloudflare.com/capture');
    expect(toReachableCameraUrl('http://cam.example.com/capture', proxy)).toBe(
      'http://cam.example.com/capture',
    );
  });
});
