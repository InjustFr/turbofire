import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import App from './App.vue';
import { createMessages, localeOf } from './i18n/index.ts';
import ComparePage from './presentation/pages/ComparePage.vue';
import FunctionsPage from './presentation/pages/FunctionsPage.vue';
import OverviewPage from './presentation/pages/OverviewPage.vue';
import './styles.css';

const router = createRouter({
    history: createWebHashHistory(),
    routes: [
        { path: '/', component: OverviewPage },
        { path: '/overview', component: OverviewPage },
        { path: '/functions', component: FunctionsPage },
        { path: '/compare', component: ComparePage },
        { path: '/:unknown(.*)*', redirect: '/' },
    ],
});

createApp(App).use(router).use(createMessages(localeOf(navigator.languages))).mount('#app');
