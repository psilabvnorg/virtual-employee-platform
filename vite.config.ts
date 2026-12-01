import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Hợp Đồng Online (bản lite, web tĩnh) nằm ở public/online-contract/ (chép lúc dev/build, xem
// scripts/copy-hopdongonline.mjs). Vercel tự trả index.html cho /online-contract/; dev server của Vite thì không
// (nó trả trang của platform), nên chuyển hướng giúp.
function onlineContract(): Plugin {
  return {
    name: "online-contract-index",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url || "").split("?")[0];
        if (path === "/online-contract") {
          res.statusCode = 302;
          res.setHeader("Location", "/online-contract/");
          return res.end();
        }
        if (path === "/online-contract/") req.url = "/online-contract/index.html";
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), onlineContract()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": { target: "http://localhost:3001", changeOrigin: true },
    },
  },
});
