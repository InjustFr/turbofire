<script setup lang="ts">
import { TooltipProvider } from 'reka-ui';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useAddress } from './application/useAddress.ts';
import { reading } from './application/useReading.ts';
import { keepEnd } from './domain/format.ts';
import { useFormat } from './presentation/useFormat.ts';

const { t, locale } = useI18n();
const { date } = useFormat();
const address = useAddress();
const route = useRoute();
const main = ref<HTMLElement>();
document.documentElement.lang = locale.value;

const tabs = computed(() => {
    const query: Record<string, string> = address.profile.value === '' ? {} : { profile: address.profile.value };
    return (['overview', 'functions', 'compare'] as const).map((name) => ({ name, to: { path: `/${name}`, query } }));
});

watch(
    () => [route.path, address.profile.value, address.text('fn'), address.text('before'), address.text('after')].join('\n'),
    async () => {
        await nextTick();
        main.value?.focus();
    },
);
</script>

<template>
    <TooltipProvider :delay-duration="200">
        <a class="skip" href="#content" @click.prevent="main?.focus()">{{ t('nav.skip') }}</a>
        <header class="header">
            <b class="header__name">Turbofire</b>
            <nav class="header__tabs" :aria-label="t('nav.label')">
                <RouterLink
                    v-for="tab in tabs"
                    :key="tab.name"
                    class="header__tab"
                    active-class="header__tab--on"
                    :to="tab.to"
                >
                    {{ t(`nav.${tab.name}`) }}
                </RouterLink>
            </nav>
            <span class="header__file">
                <span v-if="reading">{{ keepEnd(reading.label, 48) }}, {{ date(reading.createdAt) }}</span>
                <RouterLink :to="{ path: '/' }">{{ t('nav.change') }}</RouterLink>
            </span>
        </header>
        <main id="content" ref="main" class="main" tabindex="-1">
            <RouterView />
        </main>
    </TooltipProvider>
</template>

<style scoped>
.skip {
    position: absolute;
    left: -100vw;
}

.skip:focus {
    left: var(--space-8);
    top: var(--space-8);
    background: var(--white);
    padding: var(--space-8);
    z-index: 10;
}

.header {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-32);
    align-items: center;
    min-height: 4rem;
    padding-inline: var(--page-pad);
    background: var(--navy);
    color: var(--white);
}

.header__name {
    font-size: var(--text-large);
    font-weight: 800;
}

.header__tabs {
    display: flex;
    gap: var(--space-4);
    align-self: stretch;
}

.header__tab {
    display: flex;
    align-items: center;
    padding: var(--space-12) var(--space-12) var(--space-8);
    border-bottom: 0.375rem solid transparent;
    color: inherit;
    text-decoration: none;
}

.header__tab--on {
    border-color: var(--yellow);
    font-weight: 700;
}

.header__file {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-16);
    margin-left: auto;
    padding-block: var(--space-8);
    min-width: 0;
    overflow-wrap: anywhere;
}

.header__file a {
    color: inherit;
}

.header :focus-visible {
    outline-color: var(--yellow);
}

.main {
    padding: 0 var(--page-pad) var(--space-32);
}

.main:focus {
    outline: none;
}
</style>
