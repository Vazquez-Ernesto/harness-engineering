package com.ejemplo;

import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class ConfiguracionTest {

    @Test
    void usaPostgres() {
        assertTrue(Configuracion.urlBaseDeDatos().startsWith("jdbc:postgresql:"));
    }
}
