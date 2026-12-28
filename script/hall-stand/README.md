# Стенд зала (только для разработки)

Зал `features/store-scene` без приложения и движка смены. В сборку приложения не входит.

```sh
npx vite build --config script/hall-stand/vite.config.ts   # из корня репозитория, результат в dist/hall-stand
npx tsx script/hall-stand/serve.ts dist/hall-stand 5199    # та же CSP, что на боевом сервере
```

Параметры адреса: `?theme=light`, `?sound`, `?readonly`, `?seed=…`. В консоли — `window.stand`.
