<script setup lang="ts">
import { TooltipProvider } from 'reka-ui';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useAddress } from './application/useAddress.ts';
import { reading } from './application/useReading.ts';
import FullName from './presentation/components/FullName.vue';
import { useFormat } from './presentation/useFormat.ts';
import { useNarrow } from './presentation/useNarrow.ts';

const { t } = useI18n();
const { date } = useFormat();
const address = useAddress();
const route = useRoute();
const narrow = useNarrow();
const overview = computed(() => route.path === '/overview');
const SHORTENED = 18;
const main = ref<HTMLElement>();

const open = computed(() => address.profile.value !== '');
const links = computed(() => {
    const query: Record<string, string> = open.value ? { profile: address.profile.value } : {};
    const views = open.value ? (['overview', 'functions', 'calls', 'flame', 'compare'] as const) : (['compare'] as const);
    const measure = address.text('measure');
    const graph: Record<string, string> = measure ? { ...query, measure } : query;
    return views.map((name) => ({ name, to: { path: `/${name}`, query: name === 'calls' || name === 'flame' ? graph : query } }));
});

watch(
    () => [route.path, address.profile.value, address.text('fn')].join('\n'),
    async () => {
        await nextTick();
        main.value?.focus();
    },
);
</script>

<template>
    <TooltipProvider :delay-duration="200">
        <a class="skip" href="#content" @click.prevent="main?.focus()">{{ t('nav.skip') }}</a>
        <div class="shell">
            <header class="side">
                <b class="side__name">Turbofire</b>
                <nav class="side__views" :aria-label="t('nav.label')">
                    <RouterLink v-for="link in links" :key="link.name" class="side__view" active-class="side__view--on" :to="link.to">
                        {{ t(`nav.${link.name}`) }}
                    </RouterLink>
                </nav>
                <div class="side__profile">
                    <template v-if="open && reading">
                        <span v-if="!narrow" class="side__label"><FullName :text="reading.label" /></span>
                        <span v-else-if="!overview" class="side__label">
                            <FullName :text="reading.label" :shown="reading.label.length > SHORTENED ? `…${reading.label.slice(1 - SHORTENED)}` : undefined" />
                        </span>
                        <span v-if="!narrow || overview" class="side__date">{{ date(reading.createdAt) }}</span>
                    </template>
                    <RouterLink class="side__change" :to="{ path: '/' }">{{ t('nav.change') }}</RouterLink>
                </div>
            </header>
            <main id="content" ref="main" class="main" tabindex="-1">
                <RouterView />
            </main>
        </div>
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
    background: var(--panel);
    padding: var(--space-8);
    z-index: 10;
}

.shell {
    display: grid;
    grid-template-columns: 14rem minmax(0, 1fr);
    min-height: 100vh;
}

.side {
    display: flex;
    flex-direction: column;
    gap: var(--space-24);
    padding: var(--space-24) var(--space-12);
    border-right: var(--space-1) solid var(--border);
    background: var(--panel);
    min-width: 0;
}

.side__name {
    padding-inline: var(--space-8);
    font-size: var(--text-large);
    font-weight: 600;
}

.side__views {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.side__view {
    padding: var(--space-8) var(--space-12);
    border-radius: var(--radius);
    color: var(--muted);
    text-decoration: none;
}

.side__view:hover {
    background: var(--line);
    color: var(--text);
}

.side__view--on,
.side__view--on:hover {
    background: var(--blue-soft);
    color: var(--blue);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.3rem;
}

.side__profile {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding-inline: var(--space-8);
    overflow-x: auto;
}

.side__label {
    font-weight: 500;
}

.side__date {
    color: var(--muted);
    font-size: var(--text-small);
}

.main {
    padding: var(--space-16) var(--page-pad) var(--space-32);
    min-width: 0;
}

.main:focus {
    outline: none;
}

@media (width < 48rem) {
    .shell {
        display: block;
    }

    .side {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        grid-template-areas:
            'name profile change'
            'views views views';
        align-items: center;
        gap: var(--space-8) var(--space-12);
        padding: var(--space-8);
        border-right: 0;
        border-bottom: var(--space-1) solid var(--border);
    }

    .side__name {
        grid-area: name;
        padding: 0;
        font-size: var(--text-medium);
    }

    .side__views {
        grid-area: views;
        flex-direction: row;
        justify-content: space-between;
        gap: 0;
        overflow-x: auto;
        white-space: nowrap;
    }

    .side__view {
        padding: var(--space-4) var(--space-2);
    }

    .side__profile {
        display: contents;
    }

    .side__label,
    .side__date {
        grid-area: profile;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .side__label :deep(wbr) {
        display: none;
    }

    .side__change {
        grid-area: change;
    }
}
</style>
