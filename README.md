# Buscador de Fichas

App web simple para las fichas de clientes: buscás un nombre, abrís la ficha, escribís y guardás. Funciona en la compu y en el celular, y se publica gratis con GitHub Pages.

**Dirección de la app:** https://tintouriel.github.io/Buscador-de-Fichas/

## Primera vez (lo hace el administrador)

1. Abrí la app. Aparece **Configuración inicial**.
2. Elegí dos contraseñas:
   - **Contraseña para todos:** la usa el equipo para buscar, ver, editar y crear fichas.
   - **Contraseña de admin:** solo para vos. Sirve para importar, exportar, ver las fichas ocultas y cambiar contraseñas.
3. Creá un **token de GitHub**, que es el permiso para que la app guarde las fichas:
   - Entrá a https://github.com/settings/personal-access-tokens/new
   - **Repository access:** "Only select repositories" y elegí `Buscador-de-Fichas`.
   - **Permissions → Contents:** "Read and write".
   - **Expiration:** la más larga posible.
   - Tocá "Generate token", copialo y pegalo en la app.
4. Ya adentro, abrí el menú (⋯) y elegí **Importar Word (.zip)**. Elegí el zip con los `.docx` de los clientes.
   - La app agrupa los repetidos ("Juan Pérez", "Juan Perez (1)", "JUAN PEREZ - copia", "Pérez Juan 2023"…) y muestra el **más reciente**.
   - Los demás **no se borran**: quedan en **Fichas ocultas**, que no aparecen en el buscador ni se exportan.
   - Antes de importar ves todos los grupos. Si dos archivos no son la misma persona, apagás el interruptor y quedan separados.
   - Los nombres parecidos ("Carlos Fernandez" y "Carlos Fernandes") aparecen como sugerencia, y vos decidís si se unen.

## Uso diario

- En cada compu o celular se pone la contraseña **una sola vez**. Después queda conectado.
- Escribí en el buscador un nombre, un teléfono, un DNI o cualquier dato de la ficha. Tocá el resultado.
- Editá el texto y tocá **Guardar**. Si volvés atrás sin guardar, la app guarda sola.
- **Nueva ficha:** con el botón verde de abajo.
- **Sin internet:** lo que guardes queda en ese equipo y se sube solo cuando vuelve la conexión.
- **En el celular:** desde el navegador elegí "Agregar a pantalla de inicio" y queda como una app más.

## Modo administrador

Si entrás con la contraseña de admin (o desde el menú → **Modo administrador** en una compu compartida), tenés además:

- **Importar Word (.zip)**
- **Exportar todo (.zip):** un solo zip con un Word (`.docx`) por cliente. No incluye las ocultas.
- **Fichas ocultas:** ver los repetidos. Desde ahí podés "Usar esta versión" o volver a mostrarlos.
- **Ver ejemplos:** carga clientes inventados (sin repetidos) para mostrar cómo funciona. No guarda nada ni toca tus fichas.
- **Cambiar contraseñas** y **Permiso de GitHub** (para cuando vence el token).

## Seguridad

- Las fichas se guardan **cifradas** (AES-256) en la rama `datos` de este repositorio. Aunque el repositorio sea público, sin la contraseña no se pueden leer.
- Las fichas ocultas usan una clave aparte que solo se abre con la contraseña de admin. Con la contraseña para todos no se pueden leer.
- Si alguien deja de trabajar con ustedes: **cambiá la contraseña para todos**, así todos los equipos tienen que volver a entrar. Para mayor seguridad, **renová también el token** y borrá el viejo en GitHub.
- Usá contraseñas que no sean fáciles de adivinar.

## Cómo está hecho

Es una página estática: HTML, CSS y JavaScript, sin servidor. Los datos se guardan con la API de GitHub.

| Archivo | Para qué |
|---|---|
| `index.html`, `style.css` | La interfaz |
| `js/app.js` | Pantallas y botones |
| `js/store.js` | Guarda y sincroniza con GitHub (rama `datos`) |
| `js/auth.js`, `js/crypto.js` | Contraseñas y cifrado |
| `js/word.js` | Leer y crear archivos Word |
| `js/importer.js`, `js/names.js` | Detectar repetidos |
| `js/demo.js` | Modo ejemplo |
| `vendor/jszip.min.js` | Librería para zips (JSZip 3.10.1, MIT) |

Rama `datos`: `config.json` (contraseñas y token, cifrados), `fichas-XX.json` (fichas visibles, cifradas) y `ocultas-XX.json` (ocultas, cifradas con la clave de admin).
