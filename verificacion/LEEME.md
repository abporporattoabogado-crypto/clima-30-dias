# Verificación local de modelos

Compara lo que cada modelo pronosticó con 1, 2, 3, 5 y 7 días de anticipación contra lo observado en el aeropuerto de Córdoba (METAR SACO).

- Pronósticos pasados: API de corridas previas de Open-Meteo (`bajar.py`).
- Observaciones: reportes METAR del aeropuerto, tomados del archivo ASOS del Iowa Environmental Mesonet.
- Cálculo: `analizar.py`. Lluvia: día pronosticado con 1 mm o más contra día con lluvia reportada en el aeropuerto.
- Resultados del 7/12/2026 (120 días, del 9/8 al 6/12/2026): `resultados-2026-12-07.txt`.

Límites: una sola estación, cuatro meses de fines de invierno y primavera, y sin estación de referencia en Río Ceballos.
