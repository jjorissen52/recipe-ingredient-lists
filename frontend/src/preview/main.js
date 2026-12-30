import { mount } from 'svelte';
import '../app.css';
import PreviewApp from './PreviewApp.svelte';

mount(PreviewApp, {
	target: document.getElementById('app')
});
