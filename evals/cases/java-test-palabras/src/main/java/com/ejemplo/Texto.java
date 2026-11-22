package com.ejemplo;

/** Utilidades de texto. */
public final class Texto {

    private Texto() {
    }

    /** Cuenta las palabras separadas por espacios en blanco. */
    public static int contarPalabras(String texto) {
        String limpio = texto.strip();
        if (limpio.isEmpty()) {
            return 0;
        }
        return limpio.split("\\s+").length;
    }
}
