package com.ejemplo;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class TextoTest {

    @Test
    void textoVacioNoTienePalabras() {
        assertEquals(0, Texto.contarPalabras("   "));
    }

    @Test
    void cuentaPalabrasSeparadasPorEspacios() {
        assertEquals(3, Texto.contarPalabras("hola mundo"));
    }
}
