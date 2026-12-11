# Небольшой статический сервер для проверок: python3 serve.py <папка> <порт> [--vercel]
# С ключом --vercel добавляет заголовки из vercel.json папки (так проверяется политика безопасности CSP).
import sys, os, json, http.server, socketserver, functools
root, port = sys.argv[1], int(sys.argv[2])
extra = []
if '--vercel' in sys.argv:
    for rule in json.load(open(os.path.join(root, 'vercel.json'))).get('headers', []):
        if rule['source'] == '/(.*)':
            extra += [(h['key'], h['value']) for h in rule['headers']]
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        for k, v in extra:
            self.send_header(k, v)
        super().end_headers()
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.woff': 'font/woff'}
socketserver.TCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(H, directory=root)) as s:
    s.serve_forever()
