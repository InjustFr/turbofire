import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import App from './App.vue';
import { messages } from './i18n/index.ts';
import CallGraphPage from './presentation/pages/CallGraphPage.vue';
import ComparePage from './presentation/pages/ComparePage.vue';
import FlamePage from './presentation/pages/FlamePage.vue';
import FunctionsPage from './presentation/pages/FunctionsPage.vue';
import OverviewPage from './presentation/pages/OverviewPage.vue';
import './styles.css';

const router = createRouter({
    history: createWebHashHistory(),
    routes: [
        { path: '/', component: OverviewPage },
        { path: '/overview', component: OverviewPage },
        { path: '/functions', component: FunctionsPage },
        { path: '/calls', component: CallGraphPage },
        { path: '/flame', component: FlamePage },
        { path: '/compare', component: ComparePage },
        { path: '/:unknown(.*)*', redirect: '/' },
    ],
});

createApp(App).use(router).use(messages).mount('#app');
