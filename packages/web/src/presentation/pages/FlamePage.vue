<script setup lang="ts">
import { useAddress } from '../../application/useAddress.ts';
import FlameView from '../components/FlameView.vue';
import ProfileList from '../components/ProfileList.vue';

const address = useAddress();
</script>

<template>
    <ProfileList v-if="address.profile.value === ''" />
    <FlameView v-else />
</template>
