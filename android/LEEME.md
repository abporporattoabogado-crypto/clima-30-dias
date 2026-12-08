# Widgets para Android

App Android mínima («Clima 30 widgets») con tres widgets para la pantalla de inicio, pensados para Río Ceballos:

1. **Ahora**: temperatura, estado del cielo, probabilidad de lluvia y viento de la hora en curso.
2. **Próximas horas**: seis horas con temperatura y probabilidad de lluvia.
3. **Alertas y 5 días**: alerta vigente del SMN para el lugar y cinco días de mínimas, máximas y lluvia.

Al tocar un widget se abre la app web. Se actualizan cada 30 minutos (según lo permita el ahorro de batería del teléfono) y al tocar ↻.

## De dónde salen los datos

- Pronóstico: API de Open-Meteo, con la misma combinación de modelos (ECMWF, ICON y GEM) que usa la app en las 72 horas. El teléfono la consulta directamente.
- Alertas: el archivo `alertas.json` de este repositorio (alertas del SMN que la tarea automática marca para Río Ceballos). Si ese dato tiene más de 2 horas, el widget dice «sin datos recientes» en lugar de «sin alertas».
- Los widgets no usan la ubicación del teléfono: el lugar es fijo.
- Los cinco días se calculan con las horas combinadas; pueden diferir un poco de la lista «día por día» de la app, que usa los ensambles.

## Instalación

Descargar `clima30-widgets.apk` en el teléfono y abrirlo. Como no viene de Play Store, Android pide permitir la instalación desde ese origen.

## Compilación

No usa Gradle. Hacen falta un JDK, las herramientas de compilación de Android (build-tools 36 o superior) y un `android.jar` (plataforma 35):

    ANDROID_BT=<carpeta build-tools> ANDROID_JAR=<android.jar> KS=<almacén de claves> KS_PASS=<clave> ./compilar.sh

El almacén de claves de firma no está en el repositorio. Para que una versión nueva se instale encima de la anterior hay que firmarla con la misma clave.

## Estado de las pruebas

La lógica de datos (`Datos.java`) se probó aparte con respuestas reales. El APK compila, está firmado y su contenido se revisó, pero no se probó en un teléfono ni en un emulador.
