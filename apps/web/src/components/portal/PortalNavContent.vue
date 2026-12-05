<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'
import Icon from '@southneuhof/loom/components/base/Icon.vue'
import { isPortalNavItemActive, portalNavSections, resolvePortalNavTarget, type PortalNavItem } from './portalNavigation'

const emit = defineEmits<{
  navigate: []
}>()

const route = useRoute()

function active(item: PortalNavItem): boolean {
  return isPortalNavItemActive(item, route)
}

function target(item: PortalNavItem) {
  return resolvePortalNavTarget(item, route)
}
</script>

<template>
  <nav aria-label="Navigasi portal publik" class="flex flex-col gap-5">
    <section v-for="section in portalNavSections" :key="section.id" class="flex flex-col gap-1">
      <h2 class="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
        {{ section.title }}
      </h2>
      <ul class="flex flex-col gap-1">
        <li v-for="item in section.items" :key="item.id">
          <RouterLink
            :to="target(item)"
            :aria-current="active(item) ? 'page' : undefined"
            class="overlay relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            :class="
              active(item)
                ? 'bg-primary-container font-semibold text-on-primary-container shadow-sm after:bg-on-primary-container-hover focus-visible:after:bg-on-primary-container-active active:after:bg-on-primary-container-active'
                : 'font-medium text-on-surface-variant hover:text-on-surface after:bg-on-surface-variant-hover focus-visible:after:bg-on-surface-variant-active active:after:bg-on-surface-variant-active'
            "
            @click="emit('navigate')"
          >
            <span v-if="active(item)" aria-hidden="true" class="absolute inset-y-2 left-1 w-1 rounded-full bg-primary" />
            <span aria-hidden="true" class="inline-flex shrink-0">
              <Icon :name="item.icon" size="lg" />
            </span>
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
          </RouterLink>
        </li>
      </ul>
    </section>
  </nav>
</template>
