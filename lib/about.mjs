// 설정 › 정보의 버전 줄 글자 (C5): '잉크오버 1.12.1 · 맥(arm64)' / '잉크오버 1.12.1 · iPadOS 18.1'
// a: 맥 preload appInfo() {version, platform, arch, electron} 또는 아이패드 Swift appInfo {version, build, model, system, systemVersion}
// 없으면(브라우저 흉내·옛 아이패드 앱) null → 줄을 숨김
export function aboutLine(a) {
  if (!a || !a.version) return null;
  const OS = { darwin: '맥', win32: '윈도우', linux: '리눅스' };
  let where = '';
  if (a.system) where = `${a.system}${a.systemVersion ? ' ' + a.systemVersion : ''}`;
  else if (a.platform) where = `${OS[a.platform] || a.platform}${a.arch ? `(${a.arch})` : ''}`;
  return `잉크오버 ${a.version}${where ? ' · ' + where : ''}`;
}
