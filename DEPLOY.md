# Despliegue en Fly.io (gratis, con datos persistentes)

La base de datos SQLite vive en un **volumen persistente** montado en `/data`, así
que tus ventas, cobros, productos y usuarios **sobreviven** a reinicios y redeploys.

## Requisitos (una sola vez)
1. Crea una cuenta en https://fly.io (pide tarjeta, pero el uso pequeño es gratuito).
2. Instala la CLI:
   - macOS: `brew install flyctl`  (o `curl -L https://fly.io/install.sh | sh`)
3. Inicia sesión: `fly auth login`

## Primer despliegue
Desde la carpeta del proyecto:

```bash
# 1) Crea la app (NO despliegues aún). Acepta usar el fly.toml existente.
#    Si el nombre "ann-catt-black" está tomado, elige otro y actualiza fly.toml.
fly launch --no-deploy

# 2) Crea el volumen persistente para la base de datos (1 GB sobra)
fly volumes create data --size 1 --region qro

# 3) Define el secreto JWT (genera uno nuevo; NO lo subas al repo)
fly secrets set JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")"

# 4) Despliega
fly deploy
```

Al terminar, abre la app:
```bash
fly open
```

## Notas
- **Datos**: están en el volumen `data` (en `/data/obscvra.db`). Se conservan entre deploys.
- **Cold start**: con `min_machines_running = 0` la app se duerme sin tráfico y tarda
  ~1–3 s en despertar. Si no lo quieres, cambia a `1` en `fly.toml` (consume un poco más).
- **Logs**: `fly logs`
- **Backups del volumen**: Fly hace snapshots automáticos; para descargar la BD:
  `fly ssh console -C "cat /data/obscvra.db" > backup.db` (o usa `fly ssh sftp get`).
- **Región**: `qro` = Querétaro, MX. Puedes usar `mia`/`dfw` si prefieres.
- El usuario admin inicial se crea solo (seed) la primera vez:
  `admin@obscvra.mx` / `Admin123!` — **cámbialo en producción**.

## Actualizaciones futuras
Cada vez que cambies el código:
```bash
fly deploy
```
