# Exam Simulator

Simulador de exámenes tipo certificación (React + Node). Funciona de dos formas:

- **En local**, en un contenedor Docker, con los datos en SQLite (`./data`).
- **En línea**, en Vercel, con los datos en Postgres (Neon) y una contraseña de acceso. Ver [DEPLOY.md](DEPLOY.md).

## Levantar

```bash
docker compose up -d --build
```

Abre <http://localhost:3000>. Para detenerlo: `docker compose down` (el historial se conserva en `./data`).

Sin Docker (Node 22.13 o superior): `npm install && npm start`.

### Contraseña de acceso (opcional en local, necesaria en línea)

Si defines la variable `APP_PASSWORD`, el simulador pide esa contraseña antes de mostrar nada. La sesión dura 30 días por dispositivo y cambiar la contraseña cierra todas las sesiones. En Docker, descomenta `APP_PASSWORD` en `docker-compose.yml`.

## Modos

| Modo | Preguntas | Tiempo | Explicaciones |
|---|---|---|---|
| Full exam | 60 a 80, repartidas en proporción a las categorías | 100 a 120 min | Al terminar |
| Partial exam | La mitad, tomadas de la mitad más difícil del banco | La mitad | Al terminar |
| Practice | Las que elijas, filtrables por categoría | Sin reloj | Tras cada respuesta |
| Review of missed questions | Las que fallaste, dejaste en blanco o marcaste "Not sure" la última vez | Sin reloj | Tras cada respuesta |

- **Descanso**: "Take a break" detiene el reloj y oculta las preguntas. Cada respuesta se guarda al instante; puedes cerrar el navegador o reiniciar el contenedor y continuar desde la pantalla inicial. Si cierras la pestaña sin pausar, el reloj tampoco avanza mientras está cerrada.
- **Dificultad**: cada pregunta tiene `difficulty` de 1 a 5. En el examen parcial, las preguntas que has fallado antes cuentan como más difíciles.
- **Explicaciones**: en inglés por defecto, con un botón English / Español que recuerda tu elección.
- **Modo oscuro**: botón "Dark mode" / "Light mode" arriba a la derecha. Arranca según la preferencia del sistema y recuerda tu elección.
- **Teclado**: ← → para moverse, 1 a 9 para elegir opción, M para marcar, P para pausar.

## Informes

Al terminar se muestra la nota, el resultado por categoría, dificultad y tipo, la matriz de confianza y las preguntas más lentas. "Export as Markdown" (o JSON) descarga las preguntas falladas o dudosas con tu respuesta, la correcta y la explicación, listas para pedir un plan de estudio. La página History guarda todos los intentos.

## Bancos de preguntas

Cada archivo `.json` dentro de `question-bank/` es un banco. En local, al agregar o editar uno basta recargar la página; en línea hay que volver a desplegar (`npx vercel --prod`). Valídalo antes:

```bash
npm run validate                                            # con Node instalado
docker compose exec exam-simulator node scripts/validate-bank.mjs   # dentro del contenedor
```

Formato:

```json
{
  "metadata": { "title": "Nombre del banco", "difficulty": "junior" },
  "questions": [
    {
      "id": 1,
      "category": "Git & Version Control",
      "type": "single_choice",
      "difficulty": 2,
      "question": "Texto de la pregunta",
      "options": [{ "id": "a", "text": "..." }, { "id": "b", "text": "..." }],
      "correct_answers": ["a"],
      "explanation_en": "Explanation in English.",
      "explanation_es": "Explicación en español."
    }
  ]
}
```

- `type`: `single_choice`, `true_false`, `multiple_choice` (varias en `correct_answers`) o `matching` (usa `"pairs": [{ "left": "...", "right": "..." }]` en lugar de `options`).
- En el enunciado, una línea en blanco separa párrafos; un bloque de varias líneas seguidas se muestra como código.
- Las opciones se barajan en cada intento y nunca quedan en el mismo orden que la vez anterior. Las del tipo "All of the above" o "None of..." quedan al final, y True / False no se baraja.

## Estructura

```
server/core.js   API (la misma en local y en Vercel)
server/db.js     Almacenamiento: SQLite en local, Postgres (Neon) si existe DATABASE_URL
server/index.js  Servidor local / Docker: API + frontend
api/index.js     Función de Vercel que expone la API
src/             Frontend React + TypeScript
scripts/         Validador de bancos
question-bank/   Bancos de preguntas (volumen en Docker; se publican con la función en Vercel)
data/            Base SQLite con intentos en local (volumen, se crea sola)
```
