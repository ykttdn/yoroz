<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { LOGIN_ERROR_KINDS } from '../../worker/loginError'
import LoginPanel from '../components/LoginPanel.vue'

const route = useRoute()

const errorKind = computed(() => LOGIN_ERROR_KINDS.find(kind => kind === route.query.error))
</script>

<template>
  <LoginPanel :error-kind="errorKind" />
</template>
