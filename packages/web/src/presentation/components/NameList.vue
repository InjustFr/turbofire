<script setup lang="ts">
import { shortName } from '../../domain/format.ts';
import FullName from './FullName.vue';

defineProps<{ keypath: string; names: string[] }>();
</script>

<template>
    <i18n-t :keypath="keypath" scope="global" tag="span">
        <template #names>
            <template v-for="(name, index) in names" :key="index"><template v-if="index > 0">, </template><FullName :text="name" :shown="shortName(name)" /></template>
        </template>
    </i18n-t>
</template>
