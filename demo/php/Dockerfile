FROM php:8.5-cli AS build
COPY --from=extension config.m4 turbofire.c engine.h /usr/src/php/ext/turbofire/
RUN docker-php-ext-install turbofire

FROM php:8.5-cli
COPY --from=build /usr/local/lib/php/extensions/ /usr/local/lib/php/extensions/
RUN printf 'extension=turbofire\nturbofire.token=${TURBOFIRE_TOKEN}\n' > "$PHP_INI_DIR/conf.d/turbofire.ini" \
    && install -d -o 1000 -g 1000 -m 700 /tmp/turbofire
COPY index.php record.php /app/
WORKDIR /app
USER 1000:1000
CMD ["php", "-S", "0.0.0.0:8000", "index.php"]
