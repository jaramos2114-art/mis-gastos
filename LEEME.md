# Mis Gastos

App de escritorio que lee las alertas de **BAC Credomatic El Salvador** en tu Gmail y te muestra en qué se va tu dinero, cómo vas con tus presupuestos y dónde puedes ahorrar.

## Abrir la app
Doble clic en **`Abrir Mis Gastos.bat`** (o `npm start` en esta carpeta).

## Conectar tu Gmail (una sola vez)
1. Activa la verificación en dos pasos en tu cuenta de Google.
2. Entra a https://myaccount.google.com/apppasswords, escribe "Mis Gastos" y pulsa **Crear**.
3. En la app ve a **Configuración**, escribe tu correo, pega las 16 letras y pulsa **Guardar y sincronizar**.

La app solo **lee** los correos que vienen de `baccredomatic.com`. La contraseña de aplicación se guarda cifrada con Windows en esta computadora. Puedes revocarla en cualquier momento desde la misma página de Google.

## Qué correos entiende
| Correo de BAC | Cómo lo registra |
|---|---|
| Alerta PRF BAC Credomatic | Compra con tarjeta |
| Alerta Rechazo Fondos Insuficientes | Compra rechazada (no cuenta como gasto) |
| Notificación Movimiento Monetario | Transferencia |
| Retiro sin tarjeta retirado | Retiro de efectivo |

"Creación de retiro sin tarjeta" se ignora para no contar dos veces el mismo retiro.

## Dónde se guardan tus datos
En `%APPDATA%\mis-gastos\datos.json`. Nada sale de tu computadora, salvo la conexión de lectura a Gmail.

## Pruebas
`npm test` revisa el lector de correos con copias de alertas reales.

## Novedades de la versión 1.1.0

- Nuevo diseño oscuro con morado.
- Detalle por movimiento: haz clic en uno para ver todo lo que trae el correo y agregarle una nota.
- Transferencias: cuando BAC manda la "Notificación de Transferencia Local", la app muestra a quién fue y la cuenta de destino. Las demás alertas de transferencia no traen el destino, así que puedes anotarlo en la nota.
- También lee los depósitos (como ingresos) y las horas escritas sin ceros.
- Las compras en gasolineras se separan en "Gasolina" y "Tiendas de conveniencia". Se estima por el monto y la app lo marca como "estimado"; puedes corregirlo.
- "Consejos y plan": usa tus últimos meses para decirte qué cambiar, cuánto podrías ahorrar y te sugiere presupuestos que aplicas con un clic.
- En Configuración puedes poner tu ingreso mensual y volver a leer todos los correos.

## Novedades de la versión 1.2.1

- **Mi dinero actual** (Configuración): escribes cuánto tienes hoy y la app lo ajusta con tus movimientos. El Resumen muestra cuánto te queda y para cuántos días te alcanza.
- **Lugares y ofertas**: tus lugares de compra de los últimos 60 días y las ofertas o cashback revisados en páginas oficiales (BAC, n1co, n1coCupones, NIU). La lista se renueva sola desde `data/ofertas.json`, sin esperar una versión nueva.
- Las actualizaciones automáticas ahora se buscan al abrir la app.

## Novedades de la versión 1.2.2

- **Mi mes empieza el día…** (Configuración → Mi dinero y mi mes): eliges el día en que empieza tu mes, por ejemplo el 15 si te pagan ese día. Cada período va del 15 al 14 del mes siguiente, y el Resumen, los presupuestos, las alertas y los consejos lo usan.
- El Resumen muestra cuánto te queda de tu dinero y cuánto gastaste desde que lo registraste.
