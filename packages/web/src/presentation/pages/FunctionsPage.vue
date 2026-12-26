<script setup lang="ts">
import { useAddress } from '../../application/useAddress.ts';
import FunctionDetail from '../components/FunctionDetail.vue';
import FunctionsView from '../components/FunctionsView.vue';
import ProfileList from '../components/ProfileList.vue';

const address = useAddress();
</script>

<template>
    <ProfileList v-if="address.profile.value === ''" />
    <FunctionDetail v-else-if="address.number('fn') !== null" />
    <FunctionsView v-else />
</template>
