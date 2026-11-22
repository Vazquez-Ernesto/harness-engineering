package com.ejemplo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class EstadisticasTest {

    @Test
    void promedioConDecimales() {
        assertEquals(1.5, Estadisticas.promedio(1, 2));
    }

    @Test
    void sinValoresEsUnError() {
        assertThrows(IllegalArgumentException.class, Estadisticas::promedio);
    }
}
