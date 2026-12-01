# Guía de armado en protoboard — Pulsadores con sonido (Clase 9)

Circuito de referencia: Tinkercad **"Copy of Pulsadores"** (del docente).
Cada conexión de esta guía fue verificada contra el netlist real del
circuito (qué pata cae en qué agujero), no copiada de la pantalla.

**Materiales**

- 1 protoboard (400 u 830 puntos)
- 1 Arduino UNO + cable USB
- 2 botones pulsadores de 4 patas (táctil 12 mm)
- 4 resistencias 220 Ω (RA, RB, RC y RD de esta guía)
- 2 LEDs (rojo y azul)
- 1 buzzer (zumbador activo)
- 13 cables de armar

**Cómo se lee esta guía**

- Filas: los números de la protoboard (1 a 30). Columnas: mitad
  izquierda **a-b-c-d-e**, zanja central, mitad derecha **f-g-h-i-j**.
- OJO: los 5 agujeros de una misma fila y lado (a-e, o f-j) están
  conectados entre sí por dentro. **La zanja central separa**: e23 y f23
  NO se tocan por dentro. Por eso varios cables y piezas cruzan la zanja.
- Los rieles con línea azul (−) sirven de "negativo": la cadena del LED
  rojo termina en el riel azul superior.
- El LED con la pata corta (cátodo) va siempre a la fila del lado de la
  resistencia que va a GND.

---

## 1. Piezas en la protoboard (sin cables aún)

| Pieza | Dónde va | Detalle |
|---|---|---|
| LED rojo | cátodo (pata corta) en **E4**, ánodo en **E5** | vertical, columna E |
| RA (220 Ω) | pata 1 en **riel azul superior al nivel de la fila 4** (agujero X4), pata 2 en **B4** | B4 y E4 son la misma fila 4 del lado izquierdo |
| RB (220 Ω) | pata 1 en **D9**, pata 2 en **F9** | cruza la zanja en la fila 9 |
| RC (220 Ω) | pata 1 en **D21**, pata 2 en **F21** | cruza la zanja en la fila 21 |
| LED azul | cátodo en **E23**, ánodo en **E24** | vertical, columna E |
| RD (220 Ω) | pata 1 en **D26**, pata 2 en **F26** | cruza la zanja en la fila 26 |
| Botón rojo | par interno 1: filas 13 y 16 del lado **derecho** (columna F); par interno 2: filas 13 y 16 del lado **izquierdo** (columna B) | cruza la zanja |
| Botón azul | par interno 1: filas 27 y 30 lado derecho (columna F); par interno 2: filas 27 y 30 lado izquierdo (columna B) | cruza la zanja |
| Buzzer | pata **+** en **E1**, pata **−** en **H1** | cruza la zanja en la fila 1 |

**Los botones: lo que falló la clase pasada.** Un botón táctil de 4 patas
tiene dos pares conectados por dentro (par 1a-1b y par 2a-2b). En el
simulador, dos patas quedan "flotando" porque no se insertan; en la
protoboard física el botón va **cruzando la zanja**: cada par interno
queda de un lado (columna B y columna F, filas gemelas 13-13 y 16-16
para el rojo; 27-27 y 30-30 para el azul). Las patas suelen quedar un
poco abiertas para cruzar: es lo esperado. Si el botón no "hace
contacto", medir con el multímetro cuáles dos patas están conectadas
entre sí y colocar ese par vertical, cruzando el otro par al lado
contrario de la zanja.

**Resistencias: en cada LED hay DOS en serie.** El circuito del docente
tiene RA+RB con el LED rojo y RC+RD con el azul. Si el kit trae solo 2
resistencias, armar cada cadena con 1× 220 Ω y dejar el agujero de la
otra fila sin usar (el brillo cambia apenas).

---

## 2. Los cables (13, en orden de zona)

### Cables del Arduino (8)

| # | De (Arduino) | A (agujero) | Qué es |
|---|---|---|---|
| 1 | **GND** lado digital | riel azul superior (cualquier agujero del riel) | masa del LED rojo |
| 2 | **pin 2** | **B16** | señal del botón rojo |
| 3 | **pin 4** | **B30** | señal del botón azul |
| 4 | **pin 7** | **E1** | señal del buzzer |
| 5 | **GND izquierdo (el de arriba de los dos)** | **D21** (RC pata 1) | masa del LED azul |
| 6 | **GND izquierdo (el de abajo)** | **H1** (buzzer −) | masa del buzzer |
| 7 | **5V** (primer cable) | **fila 16, lado derecho (f16)** | alimentación del botón rojo |
| 8 | **5V** (segundo cable) | **fila 30, lado derecho (f30)** | alimentación del botón azul |

### Cables internos de la protoboard (5)

| # | De | A | Qué es |
|---|---|---|---|
| 9 | **E5** (ánodo LED rojo) | **F9** (pata 2 de RB) | cruza la zanja, sube 4 filas |
| 10 | **D9** (pata 1 de RB) | **B13** (botón rojo, fila 13 izquierda) | botón rojo → cadena del LED rojo |
| 11 | **E23** (cátodo LED azul) | **F21** (pata 2 de RC) | cruza la zanja hacia arriba |
| 12 | **E24** (ánodo LED azul) | **F26** (pata 2 de RD) | LED azul → su resistencia |
| 13 | **D26** (pata 1 de RD) | **B27** (botón azul, fila 27 izquierda) | botón azul → cadena del LED azul |

**Cadena del LED rojo (repaso mental):** pin 2 → botón rojo → B13 /
D9 → RB → F9 / E5 → ánodo LED rojo → cátodo E4 → RA → B4 → riel azul →
GND digital. Y al apretar, el botón manda el 5V del cable 7 por la misma
cadena.

**Cadena del LED azul:** pin 4 → botón azul → B27 / D26 → RD → F26 /
E24 → ánodo LED azul → cátodo E23 → RC → F21 / D21 → GND izquierdo.

**Buzzer:** pin 7 → E1 (+), H1 (−) → GND izquierdo.

---

## 3. Cómo sabe cada uno que funcionó

1. Con el Arduino enchufado por USB, nada debe estar encendido con los
   botones sin apretar.
2. Al apretar el **botón rojo** se enciende el **LED rojo**; al soltar
   vuelve como esté programado el pin 2 en el sketch.
3. Al apretar el **botón azul** se enciende el **LED azul** y el buzzer
   (el "grillo") suena según lo programado para el **pin 7**.
4. Si un LED queda tenue siempre: falta el cable de 5V del botón o la
   resistencia quedó en el agujero equivocado (revisar RB/RC en la
   fila 9/21 y los cables 9 y 11).
5. Si un LED no enciende nunca: el botón NO está cruzando la zanja
   (revisar la advertencia de la sección 1) o un cable quedó en la fila
   gemela equivocada: 13↔13 y 16↔16 para el rojo, 27↔27 y 30↔30 para
   el azul.

## 4. Recordatorios para el docente

- En Tinkercad quedaron patas "flotando" en los botones; en la
  protoboard física esas patas son las que cruzan la zanja: el simulador
  no dibuja el cruce, el mundo real sí.
- El LED azul quedó con cátodo ARRIBA (fila 23) y ánodo abajo (fila 24):
  pata corta arriba, pata larga abajo.
- Si el LED da el brillo al revés de lo esperado en la demostración,
  revisar que el cátodo esté del lado de la resistencia que va a GND
  (los LED no encienden al revés).
- El Arduino trae 3 GND disponibles (2 a la izquierda + 1 en el lado
  digital): esta guía usa los tres. NO usar el pin Vin ni el 3.3V.
