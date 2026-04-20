// vite.config.ts
import { defineConfig, loadEnv } from "file:///home/runner/workspace/node_modules/vite/dist/node/index.js";
import react from "file:///home/runner/workspace/node_modules/@vitejs/plugin-react/dist/index.js";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
var __vite_injected_original_import_meta_url = "file:///home/runner/workspace/vite.config.ts";
var __filename = fileURLToPath(__vite_injected_original_import_meta_url);
var __dirname = dirname(__filename);
var vite_config_default = defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const proxyConfig = {
    "/deepseek": {
      target: "https://api.deepseek.com",
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/deepseek/, ""),
      secure: false
    },
    "/api": {
      target: "http://localhost:3001",
      changeOrigin: true,
      secure: false
    },
    "/wp-relay": {
      target: "http://localhost:3001",
      changeOrigin: true,
      secure: false
    },
    "/track": {
      target: "http://localhost:3001",
      changeOrigin: true,
      secure: false
    },
    "/unsubscribe": {
      target: "http://localhost:3001",
      changeOrigin: true,
      secure: false
    }
  };
  return {
    plugins: [react()],
    define: {
      "process.env.API_KEY": JSON.stringify(env.API_KEY),
      "import.meta.env.VITE_ADMIN_SECRET": JSON.stringify(process.env.VITE_ADMIN_SECRET || "")
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "index.html"),
          widget: resolve(__dirname, "embed.html")
        },
        output: {
          // Force manual chunks to undefined to help merge, though React might still split.
          // We keep names simple. User MUST upload ALL files in dist/assets/
          entryFileNames: "assets/[name].js",
          chunkFileNames: "assets/[name].js",
          assetFileNames: "assets/[name].[ext]"
        }
      }
    },
    server: {
      proxy: proxyConfig,
      host: "0.0.0.0",
      port: 5e3,
      allowedHosts: true,
      watch: {
        ignored: ["**/.local/**", "**/node_modules/**"]
      }
    },
    preview: {
      proxy: proxyConfig,
      host: "0.0.0.0",
      port: 5e3,
      allowedHosts: true
    }
  };
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCIvaG9tZS9ydW5uZXIvd29ya3NwYWNlXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCIvaG9tZS9ydW5uZXIvd29ya3NwYWNlL3ZpdGUuY29uZmlnLnRzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9ob21lL3J1bm5lci93b3Jrc3BhY2Uvdml0ZS5jb25maWcudHNcIjtcbmltcG9ydCB7IGRlZmluZUNvbmZpZywgbG9hZEVudiB9IGZyb20gJ3ZpdGUnXG5pbXBvcnQgcmVhY3QgZnJvbSAnQHZpdGVqcy9wbHVnaW4tcmVhY3QnXG5pbXBvcnQgeyByZXNvbHZlLCBkaXJuYW1lIH0gZnJvbSAncGF0aCdcbmltcG9ydCB7IGZpbGVVUkxUb1BhdGggfSBmcm9tICd1cmwnXG5cbmNvbnN0IF9fZmlsZW5hbWUgPSBmaWxlVVJMVG9QYXRoKGltcG9ydC5tZXRhLnVybClcbmNvbnN0IF9fZGlybmFtZSA9IGRpcm5hbWUoX19maWxlbmFtZSlcblxuLy8gaHR0cHM6Ly92aXRlanMuZGV2L2NvbmZpZy9cbmV4cG9ydCBkZWZhdWx0IGRlZmluZUNvbmZpZygoeyBtb2RlIH0pID0+IHtcbiAgY29uc3QgZW52ID0gbG9hZEVudihtb2RlLCAnLicsICcnKTtcbiAgXG4gIGNvbnN0IHByb3h5Q29uZmlnID0ge1xuICAgICcvZGVlcHNlZWsnOiB7XG4gICAgICB0YXJnZXQ6ICdodHRwczovL2FwaS5kZWVwc2Vlay5jb20nLFxuICAgICAgY2hhbmdlT3JpZ2luOiB0cnVlLFxuICAgICAgcmV3cml0ZTogKHBhdGgpID0+IHBhdGgucmVwbGFjZSgvXlxcL2RlZXBzZWVrLywgJycpLFxuICAgICAgc2VjdXJlOiBmYWxzZSxcbiAgICB9LFxuICAgICcvYXBpJzoge1xuICAgICAgdGFyZ2V0OiAnaHR0cDovL2xvY2FsaG9zdDozMDAxJyxcbiAgICAgIGNoYW5nZU9yaWdpbjogdHJ1ZSxcbiAgICAgIHNlY3VyZTogZmFsc2UsXG4gICAgfSxcbiAgICAnL3dwLXJlbGF5Jzoge1xuICAgICAgdGFyZ2V0OiAnaHR0cDovL2xvY2FsaG9zdDozMDAxJyxcbiAgICAgIGNoYW5nZU9yaWdpbjogdHJ1ZSxcbiAgICAgIHNlY3VyZTogZmFsc2UsXG4gICAgfSxcbiAgICAnL3RyYWNrJzoge1xuICAgICAgdGFyZ2V0OiAnaHR0cDovL2xvY2FsaG9zdDozMDAxJyxcbiAgICAgIGNoYW5nZU9yaWdpbjogdHJ1ZSxcbiAgICAgIHNlY3VyZTogZmFsc2UsXG4gICAgfSxcbiAgICAnL3Vuc3Vic2NyaWJlJzoge1xuICAgICAgdGFyZ2V0OiAnaHR0cDovL2xvY2FsaG9zdDozMDAxJyxcbiAgICAgIGNoYW5nZU9yaWdpbjogdHJ1ZSxcbiAgICAgIHNlY3VyZTogZmFsc2UsXG4gICAgfSxcbiAgfTtcblxuICByZXR1cm4ge1xuICAgIHBsdWdpbnM6IFtyZWFjdCgpXSxcbiAgICBkZWZpbmU6IHtcbiAgICAgICdwcm9jZXNzLmVudi5BUElfS0VZJzogSlNPTi5zdHJpbmdpZnkoZW52LkFQSV9LRVkpLFxuICAgICAgJ2ltcG9ydC5tZXRhLmVudi5WSVRFX0FETUlOX1NFQ1JFVCc6IEpTT04uc3RyaW5naWZ5KHByb2Nlc3MuZW52LlZJVEVfQURNSU5fU0VDUkVUIHx8ICcnKSxcbiAgICB9LFxuICAgIGJ1aWxkOiB7XG4gICAgICByb2xsdXBPcHRpb25zOiB7XG4gICAgICAgIGlucHV0OiB7XG4gICAgICAgICAgaW5kZXg6IHJlc29sdmUoX19kaXJuYW1lLCAnaW5kZXguaHRtbCcpLFxuICAgICAgICAgIHdpZGdldDogcmVzb2x2ZShfX2Rpcm5hbWUsICdlbWJlZC5odG1sJylcbiAgICAgICAgfSxcbiAgICAgICAgb3V0cHV0OiB7XG4gICAgICAgICAgLy8gRm9yY2UgbWFudWFsIGNodW5rcyB0byB1bmRlZmluZWQgdG8gaGVscCBtZXJnZSwgdGhvdWdoIFJlYWN0IG1pZ2h0IHN0aWxsIHNwbGl0LlxuICAgICAgICAgIC8vIFdlIGtlZXAgbmFtZXMgc2ltcGxlLiBVc2VyIE1VU1QgdXBsb2FkIEFMTCBmaWxlcyBpbiBkaXN0L2Fzc2V0cy9cbiAgICAgICAgICBlbnRyeUZpbGVOYW1lczogJ2Fzc2V0cy9bbmFtZV0uanMnLFxuICAgICAgICAgIGNodW5rRmlsZU5hbWVzOiAnYXNzZXRzL1tuYW1lXS5qcycsXG4gICAgICAgICAgYXNzZXRGaWxlTmFtZXM6ICdhc3NldHMvW25hbWVdLltleHRdJ1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfSxcbiAgICBzZXJ2ZXI6IHtcbiAgICAgIHByb3h5OiBwcm94eUNvbmZpZyxcbiAgICAgIGhvc3Q6ICcwLjAuMC4wJyxcbiAgICAgIHBvcnQ6IDUwMDAsXG4gICAgICBhbGxvd2VkSG9zdHM6IHRydWUsXG4gICAgICB3YXRjaDoge1xuICAgICAgICBpZ25vcmVkOiBbJyoqLy5sb2NhbC8qKicsICcqKi9ub2RlX21vZHVsZXMvKionXSxcbiAgICAgIH0sXG4gICAgfSxcbiAgICBwcmV2aWV3OiB7XG4gICAgICBwcm94eTogcHJveHlDb25maWcsXG4gICAgICBob3N0OiAnMC4wLjAuMCcsXG4gICAgICBwb3J0OiA1MDAwLFxuICAgICAgYWxsb3dlZEhvc3RzOiB0cnVlLFxuICAgIH0sXG4gIH1cbn0pXG4iXSwKICAibWFwcGluZ3MiOiAiO0FBQ0EsU0FBUyxjQUFjLGVBQWU7QUFDdEMsT0FBTyxXQUFXO0FBQ2xCLFNBQVMsU0FBUyxlQUFlO0FBQ2pDLFNBQVMscUJBQXFCO0FBSnNILElBQU0sMkNBQTJDO0FBTXJNLElBQU0sYUFBYSxjQUFjLHdDQUFlO0FBQ2hELElBQU0sWUFBWSxRQUFRLFVBQVU7QUFHcEMsSUFBTyxzQkFBUSxhQUFhLENBQUMsRUFBRSxLQUFLLE1BQU07QUFDeEMsUUFBTSxNQUFNLFFBQVEsTUFBTSxLQUFLLEVBQUU7QUFFakMsUUFBTSxjQUFjO0FBQUEsSUFDbEIsYUFBYTtBQUFBLE1BQ1gsUUFBUTtBQUFBLE1BQ1IsY0FBYztBQUFBLE1BQ2QsU0FBUyxDQUFDLFNBQVMsS0FBSyxRQUFRLGVBQWUsRUFBRTtBQUFBLE1BQ2pELFFBQVE7QUFBQSxJQUNWO0FBQUEsSUFDQSxRQUFRO0FBQUEsTUFDTixRQUFRO0FBQUEsTUFDUixjQUFjO0FBQUEsTUFDZCxRQUFRO0FBQUEsSUFDVjtBQUFBLElBQ0EsYUFBYTtBQUFBLE1BQ1gsUUFBUTtBQUFBLE1BQ1IsY0FBYztBQUFBLE1BQ2QsUUFBUTtBQUFBLElBQ1Y7QUFBQSxJQUNBLFVBQVU7QUFBQSxNQUNSLFFBQVE7QUFBQSxNQUNSLGNBQWM7QUFBQSxNQUNkLFFBQVE7QUFBQSxJQUNWO0FBQUEsSUFDQSxnQkFBZ0I7QUFBQSxNQUNkLFFBQVE7QUFBQSxNQUNSLGNBQWM7QUFBQSxNQUNkLFFBQVE7QUFBQSxJQUNWO0FBQUEsRUFDRjtBQUVBLFNBQU87QUFBQSxJQUNMLFNBQVMsQ0FBQyxNQUFNLENBQUM7QUFBQSxJQUNqQixRQUFRO0FBQUEsTUFDTix1QkFBdUIsS0FBSyxVQUFVLElBQUksT0FBTztBQUFBLE1BQ2pELHFDQUFxQyxLQUFLLFVBQVUsUUFBUSxJQUFJLHFCQUFxQixFQUFFO0FBQUEsSUFDekY7QUFBQSxJQUNBLE9BQU87QUFBQSxNQUNMLGVBQWU7QUFBQSxRQUNiLE9BQU87QUFBQSxVQUNMLE9BQU8sUUFBUSxXQUFXLFlBQVk7QUFBQSxVQUN0QyxRQUFRLFFBQVEsV0FBVyxZQUFZO0FBQUEsUUFDekM7QUFBQSxRQUNBLFFBQVE7QUFBQTtBQUFBO0FBQUEsVUFHTixnQkFBZ0I7QUFBQSxVQUNoQixnQkFBZ0I7QUFBQSxVQUNoQixnQkFBZ0I7QUFBQSxRQUNsQjtBQUFBLE1BQ0Y7QUFBQSxJQUNGO0FBQUEsSUFDQSxRQUFRO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxNQUFNO0FBQUEsTUFDTixNQUFNO0FBQUEsTUFDTixjQUFjO0FBQUEsTUFDZCxPQUFPO0FBQUEsUUFDTCxTQUFTLENBQUMsZ0JBQWdCLG9CQUFvQjtBQUFBLE1BQ2hEO0FBQUEsSUFDRjtBQUFBLElBQ0EsU0FBUztBQUFBLE1BQ1AsT0FBTztBQUFBLE1BQ1AsTUFBTTtBQUFBLE1BQ04sTUFBTTtBQUFBLE1BQ04sY0FBYztBQUFBLElBQ2hCO0FBQUEsRUFDRjtBQUNGLENBQUM7IiwKICAibmFtZXMiOiBbXQp9Cg==
