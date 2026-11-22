package com.ejemplo;

/** Cálculos sobre listas de valores enteros. */
public final class Estadisticas {

    private Estadisticas() {
    }

    /** Media aritmética de los valores (con decimales). */
    public static double promedio(int... valores) {
        if (valores.length == 0) {
            throw new IllegalArgumentException("Se necesita al menos un valor");
        }
        int suma = 0;
        for (int v : valores) {
            suma += v;
        }
        return suma / valores.length;
    }
}
