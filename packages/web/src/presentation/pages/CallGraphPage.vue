<script setup lang="ts">
import { useAddress } from '../../application/useAddress.ts';
import CallGraphView from '../components/CallGraphView.vue';
import ProfileList from '../components/ProfileList.vue';

const address = useAddress();
</script>

<template>
    <ProfileList v-if="address.profile.value === ''" />
    <CallGraphView v-else />
</template>
