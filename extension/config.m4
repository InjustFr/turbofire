PHP_ARG_ENABLE([turbofire], [whether to enable turbofire], [AS_HELP_STRING([--enable-turbofire], [Enable the Turbofire profiler])])
if test "$PHP_TURBOFIRE" != "no"; then
  PHP_ADD_LIBRARY(pthread,, TURBOFIRE_SHARED_LIBADD)
  PHP_SUBST(TURBOFIRE_SHARED_LIBADD)
  PHP_NEW_EXTENSION(turbofire, turbofire.c, $ext_shared,, -Wall -Wextra -Wno-unused-parameter -DZEND_ENABLE_STATIC_TSRMLS_CACHE=1)
fi
