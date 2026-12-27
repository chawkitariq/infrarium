package main

import (
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/chawkitariq/infrarium/engine/internal/api"
	"github.com/chawkitariq/infrarium/engine/internal/store"
)

// mcpPort is tried first. Programs keep the address, so it must not move.
const mcpPort = "47810"

// openMCP listens where it did the last time. When something else took that
// port, agents over HTTP wait: a new address would break every program.
func openMCP(st *store.Store) (net.Listener, string, error) {
	port, err := st.Setting("mcp_port")
	if err != nil {
		return nil, "", err
	}
	known := port != ""
	if !known {
		port = mcpPort
	}
	ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", port))
	if err != nil && !known {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
	}
	if err != nil {
		return nil, "", nil // everything else works, and the app says it
	}
	if !known {
		if err := st.Set("mcp_port", strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)); err != nil {
			ln.Close()
			return nil, "", err
		}
	}
	return ln, "http://" + ln.Addr().String() + "/mcp", nil
}

// mcpOverHTTP is the same server as the command "mcp". It holds no session: each
// request brings its key, so an access that is taken back stops at once.
func mcpOverHTTP(s *api.Server, c client, addr string) http.Handler {
	_, port, _ := net.SplitHostPort(addr)
	h := mcp.NewStreamableHTTPHandler(func(r *http.Request) *mcp.Server {
		me := c
		me.agent = r.Header.Get("Infrarium-Agent") // set below, never by the caller
		return mcpServer(me.asAgent)
	}, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, MaxRequestBodyBytes: 1 << 20, PropagateRequestCancellation: true})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); {
		case r.Host != "127.0.0.1:"+port && r.Host != "localhost:"+port:
			http.Error(w, "Unexpected address.", http.StatusForbidden)
		case r.Header.Get("Origin") != "": // only web pages say where they come from
			http.Error(w, "Web pages cannot use Infrarium.", http.StatusForbidden)
		case r.URL.Path != "/mcp":
			http.NotFound(w, r)
		default:
			id, known := "", false
			if ok {
				id, known = s.AgentWithKey(key)
			}
			if !known {
				w.Header().Set("WWW-Authenticate", "Bearer")
				http.Error(w, "This agent has no access. A person gives one in Infrarium, under Agents.", http.StatusUnauthorized)
				return
			}
			r.Header.Set("Infrarium-Agent", id)
			w.Header().Set("Cache-Control", "no-store")
			h.ServeHTTP(w, r)
		}
	})
}
