# Publicar el simulador en Vercel

En línea, el simulador usa:

- **Vercel** (plan Hobby, gratis para uso personal): sirve la página y ejecuta la API como una función.
- **Neon** (Postgres, plan gratuito): guarda intentos, pausas e historial. Se crea desde Vercel.
- **Contraseña de acceso**: la variable `APP_PASSWORD`. Sin ella, cualquiera con el enlace podría usar tu simulador.

El historial en línea empieza vacío. Lo que tienes en `data/exam.db` sigue siendo solo de tu copia local.

## Antes de empezar

- Una cuenta en <https://vercel.com> (puedes entrar con GitHub, GitLab o tu email).
- Node.js instalado en tu computadora (ya lo usas para este proyecto).

Todos los comandos se ejecutan en PowerShell, dentro de la carpeta del proyecto:

```powershell
cd D:\Socrates\Documents\react\exam-simulator
npm install
```

## 1. Crear el proyecto en Vercel

```powershell
npx vercel login
npx vercel
```

`npx vercel` hace unas preguntas. Respuestas:

| Pregunta | Respuesta |
|---|---|
| Set up and deploy? | **Y** |
| Which scope? | Tu cuenta |
| Link to existing project? | **N** |
| Project name | `exam-simulator` (o el que quieras) |
| In which directory is your code located? | `./` |
| Want to modify these settings? | **N** (la configuración ya está en `vercel.json`) |

Este primer despliegue todavía no funciona del todo: la página carga, pero la API responde que falta la base de datos. Es lo esperado; se arregla en el paso 2.

## 2. Crear la base de datos (Neon)

1. Abre <https://vercel.com/dashboard> y entra al proyecto **exam-simulator**.
2. Pestaña **Storage** → **Create Database** → elige **Neon** (Postgres).
3. Plan gratuito. Como región, elige **US East (Washington, D.C.)**: es la misma región donde Vercel ejecuta las funciones por defecto, así cada consulta es más rápida.
4. Cuando pregunte a qué proyecto conectarla, elige **exam-simulator** y deja marcados los entornos (Production, Preview, Development).

Vercel agrega sola la variable `DATABASE_URL`. Las tablas se crean automáticamente la primera vez que usas el simulador.

## 3. Poner la contraseña

1. En el proyecto: **Settings** → **Environment Variables**.
2. Agrega:
   - **Key:** `APP_PASSWORD`
   - **Value:** la contraseña que quieras usar (larga, que no uses en otro lado).
   - **Environments:** Production (y Preview si vas a usar despliegues de prueba).
3. Guarda.

## 4. Publicar la versión final

Las variables solo se aplican a despliegues nuevos, así que vuelve a desplegar:

```powershell
npx vercel --prod
```

Al terminar muestra la dirección, algo como `https://exam-simulator-tuusuario.vercel.app`. Ábrela, escribe la contraseña y listo. La sesión dura 30 días en cada dispositivo.

## Actualizar después

Cada vez que cambies algo (por ejemplo, un banco de preguntas nuevo en `question-bank/`):

```powershell
npm run validate
npx vercel --prod
```

Los bancos se publican junto con la API, así que un banco nuevo solo aparece en línea después de desplegar.

**Opcional:** si subes el proyecto a un repositorio de GitHub y lo conectas en **Settings → Git**, cada `git push` publica solo y ya no necesitas `npx vercel --prod`.

## Cambiar la contraseña

Cambia `APP_PASSWORD` en **Settings → Environment Variables** y ejecuta `npx vercel --prod`. Todas las sesiones abiertas se cierran y hay que entrar con la contraseña nueva.

## Si algo falla

| Síntoma | Causa probable |
|---|---|
| "The database is not available: DATABASE_URL is not set" | La base de Neon no está conectada al proyecto (paso 2), o no volviste a desplegar después de conectarla (paso 4). |
| La página no pide contraseña | `APP_PASSWORD` no está en el entorno Production, o no volviste a desplegar. |
| "Question bank not found" | El banco no se incluyó en el despliegue: revisa que el archivo esté en `question-bank/` y ejecuta `npx vercel --prod`. |
| Cualquier otro error | En el proyecto de Vercel: **Logs** muestra el detalle de cada error de la API. |

## Seguir usándolo en local

Nada cambia en tu computadora: `docker compose up -d --build` (o `npm start`) sigue usando SQLite en `data/`. Si quieres contraseña también en local, define `APP_PASSWORD` (ver `docker-compose.yml`).
