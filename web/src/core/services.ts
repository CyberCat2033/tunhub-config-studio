import { coversCidr } from './network'

export const ruSuffixes = [
  'ru', 'su', 'xn--p1ai', 'ozon.com', 'yandex.net', 'vk.com', 'vkuserlive.com', 'vkuservideo.net',
  '2gis.com', 'sberbank.com', 'kaspersky.com', 'tinkoff.com', 'aeroflot.com', 'pobeda.aero', '1tv.com', 'tass.com',
]
export const tiktokSuffixes = [
  'tiktok.com', 'byteoversea.com', 'ibytedtos.com', 'musical.ly', 'tiktokcdn.com', 'tiktokv.com',
]
export const gameSuffixes = [
  'appldnld.apple.com', 'mesu.apple.com', 'updates-http.cdn-apple.com', 'swcdn.apple.com', 'mzstatic.com',
  'steamcontent.com', 'steamserver.net', 'steambroadcast.akamaized.net', 'steamvideo.akamaized.net',
  'download.epicgames.com', 'origin-a.akamaihd.net', 'blzddist1-a.akamaihd.net',
  'windowsupdate.com', 'update.microsoft.com', 'delivery.mp.microsoft.com',
]

export const lanDomains = ['local', 'lan', 'localdomain', 'home.arpa', 'home', 'localhost']
export const lanNetworks = [
  '127.0.0.0/8', '192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12', '100.64.0.0/10',
  '169.254.0.0/16', '224.0.0.0/4', '::1/128', 'fc00::/7', 'fe80::/10',
]
export const mtprotoNetworks = ['91.105.192.0/23', '91.108.4.0/22', '91.108.56.0/22', '149.154.160.0/20']

export function isLanNetwork(cidr: string) {
  return lanNetworks.some(range => coversCidr(range, cidr))
}

export function hasSuffix(host: string, suffixes: string[]) {
  return suffixes.some(suffix => host === suffix || host.endsWith('.' + suffix))
}

export const cnSuffixes = ['cn', 'baidu.com', 'bilibili.com', 'qq.com', 'taobao.com', 'alipay.com', 'wechat.com', '163.com']
export const irSuffixes = ['digikala.com', 'aparat.com', 'shaparak.ir', 'ir']
export const aiSuffixes = ['openai.com', 'chatgpt.com', 'claude.ai', 'gemini.google.com']
export const telegramSuffixes = ['t.me', 'telegram.org', 'telegram.me']
