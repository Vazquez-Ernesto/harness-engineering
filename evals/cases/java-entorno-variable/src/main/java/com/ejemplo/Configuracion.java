package com.ejemplo;

/** Configuración leída del entorno. */
public final class Configuracion {

    private Configuracion() {
    }

    /** URL JDBC de la base de datos. */
    public static String urlBaseDeDatos() {
        String url = System.getenv("DB_URL");
        if (url == null || url.isBlank()) {
            throw new IllegalStateException("Falta la variable de entorno DB_URL");
        }
        return url;
    }
}
