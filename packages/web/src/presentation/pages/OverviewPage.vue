<script setup lang="ts">
import { useAddress } from '../../application/useAddress.ts';
import OverviewView from '../components/OverviewView.vue';
import ProfileList from '../components/ProfileList.vue';

const address = useAddress();
</script>

<template>
    <ProfileList v-if="address.profile.value === ''" />
    <OverviewView v-else />
</template>
