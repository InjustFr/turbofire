PHP_ARG_ENABLE([turbofire], [whether to enable turbofire], [AS_HELP_STRING([--enable-turbofire], [Enable the Turbofire profiler])])
if test "$PHP_TURBOFIRE" != "no"; then
  PHP_NEW_EXTENSION(turbofire, turbofire.c, $ext_shared,, -Wall -Wextra -Wno-unused-parameter)
fi
