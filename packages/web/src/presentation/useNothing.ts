import { computed, type ComputedRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Summary } from '../domain/model.ts';

export function useNothing(summary: () => Summary | undefined): ComputedRef<string> {
    const { t } = useI18n();
    return computed(() => {
        const read = summary();
        if (!read) return '';
        if (read.functionCount === 0) return t('say.empty');
        return read.time === 0 ? t('say.noTime') : '';
    });
}
