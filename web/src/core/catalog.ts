import type { Service } from './lanes'

export interface Explanation { en: string; ru: string }
const text = (en: string, ru: string): Explanation => ({ en, ru })

const services = {
  banks: text('Russian services and banks, including .ru, .su and .рф. DNS stays independent.', 'Российские сервисы и банки, включая .ru, .su и .рф. DNS настраивается отдельно.'),
  games: text('Route game downloads and operating system updates together.', 'Общий маршрут для загрузок игр и обновлений ОС.'),
  torrents: text('Matches destination ports 6881–6889. Other P2P ports follow later rules.', 'Порты назначения 6881–6889. Для остальных портов P2P действуют следующие правила.'),
  tiktok: text('TikTok domains and the remote TikTok list use this lane.', 'Домены TikTok и удалённый список TikTok используют этот маршрут.'),
  ads: text('Enable blocking to add the ads list and a rejection rule.', 'Включите блокировку, чтобы добавить список рекламы и правило отклонения.'),
  global: text('MATCH handles traffic that passed all earlier rules.', 'MATCH обрабатывает трафик, который не подошёл под предыдущие правила.'),
  custom: text('An individual rule. Its position determines priority.', 'Отдельное правило. Приоритет зависит от его позиции.'),
} satisfies Record<Service | 'custom', Explanation>

const explainers = {
  fakeip: text('The core returns a virtual address and remembers the domain. Exclude clients that need real addresses.', 'Ядро возвращает виртуальный адрес и запоминает домен. Для клиентов, которым нужен реальный адрес, добавьте исключение.'),
  dot: text('DoT carries DNS over TLS, usually on port 853. DoH uses HTTPS and can work where 853 is blocked.', 'DoT передаёт DNS через TLS, обычно по порту 853. DoH использует HTTPS и может работать при блокировке 853.'),
  quic: text('Reject UDP 443 before GeoIP to avoid resolving the host first. Browsers may retry over TCP.', 'Блокировка UDP 443 до GeoIP позволяет пропустить DNS-запрос. Браузер может повторить попытку по TCP.'),
  noleak: text('An empty group defaults to COMPATIBLE, which connects directly. A fallback group with only offline members retries its first member.', 'Пустая группа по умолчанию использует прямое соединение COMPATIBLE. Если все узлы fallback недоступны, группа повторяет попытку через первый узел.'),
  mtproto: text('Telegram can use MTProto on port 443. Skipping its subnets avoids waiting for a TLS handshake.', 'Telegram может использовать MTProto на порту 443. Исключения для его подсетей позволяют не ждать рукопожатия TLS.'),
}

const tun = {
  enable: text('Capture IP traffic through a virtual interface.', 'Перехватывать IP-трафик через виртуальный интерфейс.'),
  stack: text('Select the system, gVisor or mixed network stack.', 'Выбрать сетевой стек системы, gVisor или mixed.'),
  'auto-route': text('Install routes for the tunnel.', 'Добавить маршруты для туннеля.'),
  'auto-detect-interface': text('Detect the outgoing network interface.', 'Автоматически выбирать внешний сетевой интерфейс.'),
  'dns-hijack': text('Send matching DNS requests to the built-in resolver.', 'Передавать указанные DNS-запросы встроенному резолверу.'),
  'strict-route': text('Restrict routes outside the tunnel.', 'Ограничить маршруты за пределами туннеля.'),
  mtu: text('Largest packet size in bytes before fragmentation.', 'Максимальный размер пакета в байтах до фрагментации.'),
  'udp-timeout': text('Expire idle UDP sessions after this many seconds.', 'Закрывать неактивные UDP-сессии через указанное число секунд.'),
}

const dns = {
  enable: text('Enable the built-in DNS resolver.', 'Включить встроенный DNS-резолвер.'),
  ipv6: text('Allow IPv6 addresses in DNS responses.', 'Разрешить IPv6-адреса в ответах DNS.'),
  'use-system-hosts': text('Consult the system hosts file.', 'Учитывать системный файл hosts.'),
  'use-hosts': text('Consult static entries in this profile.', 'Учитывать статические записи профиля.'),
  'respect-rules': text('Apply routing rules to DNS connections.', 'Применять правила маршрутизации к соединениям DNS.'),
  'cache-algorithm': text('Choose how cached answers are evicted.', 'Выбрать способ удаления записей из кэша.'),
  'enhanced-mode': explainers.fakeip,
  'fake-ip-range': text('Address pool reserved for virtual answers.', 'Диапазон адресов для виртуальных ответов.'),
  'fake-ip-ttl': text('Lifetime of a virtual DNS answer in seconds.', 'Срок действия виртуального ответа DNS в секундах.'),
  'fake-ip-filter-mode': text('Apply the list as exclusions or inclusions.', 'Использовать список для исключения или включения доменов.'),
  'fake-ip-filter': text('Patterns that change which domains receive virtual addresses.', 'Шаблоны для выбора доменов с виртуальными адресами.'),
  'default-nameserver': text('Bootstrap resolver hostnames before other DNS servers are reachable.', 'Разрешать имена DNS-серверов при запуске.'),
  'proxy-server-nameserver': text('Resolve proxy server hostnames.', 'Разрешать имена прокси-серверов.'),
  nameserver: text('Default resolvers for domain queries.', 'Основные серверы для доменных запросов.'),
  'direct-nameserver-follow-policy': text('Apply domain policy to direct lookups.', 'Применять доменные политики к прямым запросам.'),
  'direct-nameserver': text('Resolvers for direct connections.', 'DNS-серверы для прямых соединений.'),
  'nameserver-policy': text('Choose resolvers by domain or rule set.', 'Выбирать DNS-серверы по домену или списку правил.'),
}

const sniffer = {
  enable: text('Inspect protocol headers for a destination name.', 'Искать имя назначения в заголовках протокола.'),
  'force-dns-mapping': text('Inspect connections with DNS mappings too.', 'Анализировать также соединения с сопоставлением DNS.'),
  'parse-pure-ip': text('Inspect connections made directly to an IP.', 'Анализировать соединения по IP без имени.'),
  'override-destination': text('Use the detected name as the destination.', 'Использовать обнаруженное имя как адрес назначения.'),
  sniff: text('Choose the protocols to inspect.', 'Выбрать протоколы для анализа.'),
  HTTP: text('Read the HTTP Host header.', 'Читать заголовок Host в HTTP.'),
  TLS: text('Look for the TLS server name.', 'Искать имя сервера в TLS.'),
  QUIC: text('Inspect QUIC over UDP.', 'Анализировать QUIC поверх UDP.'),
  ports: text('Only inspect these destination ports.', 'Проверять только эти порты назначения.'),
  'skip-dst-address': text('Exclude destination subnets from inspection.', 'Исключить подсети назначения из анализа.'),
  'skip-domain': text('Skip matching domain names.', 'Пропускать подходящие доменные имена.'),
}

const proxyGroups = {
  name: text('Reference this name from rules or other groups.', 'Используйте это имя в правилах и других группах.'),
  type: text('Choose how a member is selected.', 'Задать способ выбора узла.'),
  url: text('Endpoint used to check availability.', 'Адрес для проверки доступности.'),
  'expected-status': text('HTTP status that indicates success.', 'Код HTTP успешной проверки.'),
  'include-all-proxies': text('Include available profile nodes.', 'Включить доступные узлы профиля.'),
  'include-all-providers': text('Include all proxy providers.', 'Подключить всех провайдеров прокси.'),
  'include-all': text('Include profile nodes and providers.', 'Подключить узлы профиля и провайдеров.'),
  filter: text('Include nodes matching this name pattern.', 'Включить узлы с именем по шаблону.'),
  'exclude-filter': text('Exclude names matching this pattern.', 'Исключить имена по шаблону.'),
  'exclude-type': text('Exclude protocol types separated by a vertical bar.', 'Исключить типы протоколов через вертикальную черту.'),
  'empty-fallback': explainers.noleak,
  interval: text('Seconds between health checks.', 'Интервал проверок в секундах.'),
  timeout: text('Health check deadline in milliseconds.', 'Тайм-аут проверки в миллисекундах.'),
  'max-failed-times': text('Failed connections before a new check.', 'Число сбоев подключения до новой проверки.'),
  lazy: text('Defer checks for unused groups.', 'Откладывать проверку неиспользуемых групп.'),
  hidden: text('Hide the group in client selectors.', 'Скрыть группу в меню клиента.'),
  proxies: text('Ordered node or group names.', 'Упорядоченный список узлов или групп.'),
  use: text('Load nodes from these providers.', 'Загрузить узлы указанных провайдеров.'),
  strategy: text('Choose a load balancing strategy.', 'Выбрать способ распределения нагрузки.'),
}

export const catalog = {
  services, explainers, tun, dns, sniffer, 'proxy-groups': proxyGroups,
  protection: {
    noLeak: explainers.noleak, blockQuic: explainers.quic, dotDns: explainers.dot, mtproto: explainers.mtproto,
  },
}
