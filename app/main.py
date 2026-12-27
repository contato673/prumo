"""Abre o Prumo. Com --serve [porta], só liga o servidor e mostra o endereço (para testes)."""
import os
import sys
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server  # noqa: E402


def main():
    if "--serve" in sys.argv:
        i = sys.argv.index("--serve")
        st, _, url = server.start(int(sys.argv[i + 1]) if len(sys.argv) > i + 1 else 0)
        print(url, flush=True)
        try:
            threading.Event().wait()
        finally:
            st.shutdown()
        return

    # Sem isto o WebView2 desacelera a exportação quando a janela fica atrás de outra.
    os.environ.setdefault("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                          "--disable-background-timer-throttling --disable-renderer-backgrounding "
                          "--disable-backgrounding-occluded-windows")
    import webview
    if os.environ.get("PRUMO_DEPURAR"):      # só para os testes: deixa o roteiro dirigir a janela
        webview.settings["REMOTE_DEBUGGING_PORT"] = int(os.environ["PRUMO_DEPURAR"])
    st, _, url = server.start()
    st.window = webview.create_window("Prumo", url, width=1440, height=880, min_size=(1000, 640),
                                      background_color="#1b1c1a", text_select=False)
    try:
        webview.start(gui="edgechromium", private_mode=False, storage_path=os.path.join(server.HOME, "webview"))
    finally:
        st.shutdown()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        server.log(traceback.format_exc())
        raise
