# Local server for the sim that tells the browser never to cache, so edits show on a normal reload.
import http.server, functools, os
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1', 8000), functools.partial(H, directory=os.path.dirname(os.path.abspath(__file__)))).serve_forever()
