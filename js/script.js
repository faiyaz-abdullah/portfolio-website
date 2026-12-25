/*
 * Site behaviour, shared by every page. Plain JavaScript, no dependencies.
 * Each block only runs when its elements are on the page.
 *
 *   1. Mobile menu
 *   2. Back-to-top button
 *   3. List search (publications, datasets, projects)
 *   4. Abstract / details toggles
 *   5. Blog: reading progress and contents highlight
 *   6. Blog: math rendering (pages that load KaTeX)
 *   7. Home: collaborators strip (drift, pause/play, previous/next)
 *   8. Publications: sort by year (default) or by type
 *   9. Talks: photo viewer
 */
(function () {
    'use strict';

    // 1. Mobile menu
    var menu = document.querySelector('.overlay');
    var openButton = document.getElementById('trigger-overlay');

    if (menu && openButton) {
        var closeButton = menu.querySelector('.overlay-close');

        var setMenu = function (open) {
            menu.classList.toggle('open', open);
            document.body.classList.toggle('menu-open', open);
            openButton.setAttribute('aria-expanded', open ? 'true' : 'false');
        };

        openButton.addEventListener('click', function () { setMenu(true); });
        if (closeButton) {
            closeButton.addEventListener('click', function () { setMenu(false); });
        }
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') { setMenu(false); }
        });
    }

    // 2. Back-to-top button
    var toTop = document.getElementById('back-to-top');

    if (toTop) {
        var updateToTop = function () {
            toTop.classList.toggle('show', window.pageYOffset > 400);
        };
        window.addEventListener('scroll', updateToTop, { passive: true });
        toTop.addEventListener('click', function () {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        updateToTop();
    }

    // 3. List search: <input data-filter="#list" data-filter-empty="#emptyMessage">
    [].forEach.call(document.querySelectorAll('[data-filter]'), function (input) {
        var scope = document.querySelector(input.getAttribute('data-filter'));
        var empty = document.querySelector(input.getAttribute('data-filter-empty'));
        if (!scope) { return; }

        var items = [].slice.call(scope.querySelectorAll('.pub-item'));
        items.forEach(function (item) {
            item.setAttribute('data-haystack', item.textContent.toLowerCase().replace(/\s+/g, ' '));
        });

        input.addEventListener('input', function () {
            var q = input.value.trim().toLowerCase();
            var total = 0;

            items.forEach(function (item) {
                var hit = !q || item.getAttribute('data-haystack').indexOf(q) !== -1;
                item.style.display = hit ? '' : 'none';
                if (hit) { total++; }
            });

            // hide a whole group (e.g. "Workshop Papers") when none of its items match;
            // looked up each time because the publications page can rebuild its groups
            [].forEach.call(scope.querySelectorAll('.pub-group'), function (group) {
                var visible = [].some.call(group.querySelectorAll('.pub-item'), function (item) {
                    return item.style.display !== 'none';
                });
                group.style.display = visible ? '' : 'none';
            });

            if (empty) { empty.style.display = total ? 'none' : 'block'; }
        });
    });

    // 4. Abstract / details toggles: <button class="pub-toggle" aria-controls="panelId">
    [].forEach.call(document.querySelectorAll('.pub-toggle'), function (button) {
        var panel = document.getElementById(button.getAttribute('aria-controls'));
        var label = button.querySelector('.pub-toggle-label');
        var base = label ? label.textContent : '';
        if (!panel) { return; }

        button.addEventListener('click', function () {
            var open = button.getAttribute('aria-expanded') === 'true';
            button.setAttribute('aria-expanded', open ? 'false' : 'true');
            panel.hidden = open;
            if (label) { label.textContent = open ? base : 'hide ' + base; }
        });
    });

    // 5. Blog: reading progress bar and current-section highlight in the contents
    var article = document.querySelector('.article');
    var bar = document.getElementById('read-progress');
    var tocLinks = [].slice.call(document.querySelectorAll('.toc a[href^="#"]'));
    var sections = tocLinks.map(function (link) {
        return document.getElementById(link.getAttribute('href').slice(1));
    }).filter(Boolean);

    if (article && (bar || sections.length)) {
        var onScroll = function () {
            if (bar) {
                var rect = article.getBoundingClientRect();
                var total = article.offsetHeight - window.innerHeight;
                var done = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
                bar.style.transform = 'scaleX(' + done + ')';
            }

            if (sections.length) {
                var current = sections[0].id;
                sections.forEach(function (section) {
                    if (section.getBoundingClientRect().top <= 140) { current = section.id; }
                });
                tocLinks.forEach(function (link) {
                    link.classList.toggle('is-active', link.getAttribute('href') === '#' + current);
                });
            }
        };

        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        onScroll();
    }

    // 6. Blog: render the \( inline \) and \[ display \] math in the article.
    //    Only pages that load KaTeX (and its auto-render add-on) have renderMathInElement.
    if (article) {
        document.addEventListener('DOMContentLoaded', function () {
            if (!window.renderMathInElement) { return; }
            window.renderMathInElement(article, {
                delimiters: [
                    { left: '\\[', right: '\\]', display: true },
                    { left: '\\(', right: '\\)', display: false }
                ],
                throwOnError: false
            });
        });
    }

    // 7. Home: collaborators strip. The cards drift right to left; the buttons pause/play
    //    it and step one card back or forward. The list is in the track twice, so the
    //    position wraps around one list's width and the loop never shows a seam.
    //    Without this script the CSS animation drifts the strip and the buttons stay hidden.
    var strip = document.querySelector('.collab-marquee');
    var stripControls = document.querySelector('.collab-controls');

    if (strip && stripControls && window.requestAnimationFrame) {
        var track = strip.querySelector('.collab-track');
        var firstList = track.querySelector('.collab-list');
        var pauseButton = stripControls.querySelector('[data-collab="pause"]');
        var pauseIcon = pauseButton.querySelector('span');
        var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        var speed = 40;                 // drift speed, px per second
        var offset = 0;                 // how far the track has moved left, px
        var playing = !reducedMotion;   // reduced motion: start paused, step with the arrows
        var hovering = false;
        var glide = null;               // set while an arrow button moves the strip
        var lastTime = null;
        var frameId = null;

        var loopWidth = function () { return firstList.getBoundingClientRect().width; };
        var cardStep = function () {
            var card = firstList.querySelector('.collab-card');
            var gap = parseFloat(window.getComputedStyle(firstList).columnGap) || 0;
            return card ? card.getBoundingClientRect().width + gap : 0;
        };
        var wrap = function (x) {
            var w = loopWidth();
            return w ? ((x % w) + w) % w : 0;
        };
        var draw = function () {
            track.style.transform = 'translateX(' + (-wrap(offset)) + 'px)';
        };

        var frame = function (now) {
            var dt = lastTime === null ? 0 : Math.min(now - lastTime, 100) / 1000;
            lastTime = now;
            if (glide) {
                var t = Math.min(1, (now - glide.start) / glide.duration);
                offset = glide.from + (glide.to - glide.from) * (1 - Math.pow(1 - t, 3));
                if (t === 1) { glide = null; offset = wrap(offset); }
            } else if (playing && !hovering) {
                offset = wrap(offset + speed * dt);
            }
            draw();
            frameId = window.requestAnimationFrame(frame);
        };
        var start = function () {
            if (frameId === null) { lastTime = null; frameId = window.requestAnimationFrame(frame); }
        };
        var stop = function () {
            if (frameId !== null) { window.cancelAnimationFrame(frameId); frameId = null; }
        };

        var setPlaying = function (on) {
            playing = on;
            pauseButton.setAttribute('aria-label', on ? 'Pause scrolling' : 'Resume scrolling');
            pauseButton.setAttribute('aria-pressed', on ? 'false' : 'true');
            pauseIcon.className = on ? 'ion-pause' : 'ion-play';
        };
        var move = function (direction) {
            var to = (glide ? glide.to : offset) + direction * cardStep();
            if (reducedMotion) { glide = null; offset = wrap(to); draw(); return; }
            glide = { from: offset, to: to, start: window.performance.now(), duration: 450 };
        };

        stripControls.querySelector('[data-collab="prev"]').addEventListener('click', function () { move(-1); });
        stripControls.querySelector('[data-collab="next"]').addEventListener('click', function () { move(1); });
        pauseButton.addEventListener('click', function () { setPlaying(!playing); });
        strip.addEventListener('mouseenter', function () { hovering = true; });
        strip.addEventListener('mouseleave', function () { hovering = false; });

        // only animate while the strip is on screen
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (entries) {
                if (entries[0].isIntersecting) { start(); } else { stop(); }
            }).observe(strip);
        } else {
            start();
        }

        strip.classList.add('is-js');
        stripControls.hidden = false;
        setPlaying(playing);
        draw();
    }

    // 8. Publications: a Year / Type switch. The HTML lists the papers by type (journal,
    //    conference, ...). The script adds a second view grouped by data-year, newest first,
    //    and moves the same items between the two views (never copies them, so links such
    //    as publications.html#pub-c1 keep working). Papers without a year (under review,
    //    in preparation) keep their own groups at the end. The year view is the default.
    var viewSwitch = document.querySelector('.view-switch[data-view-for]');
    var pubList = viewSwitch && document.querySelector(viewSwitch.getAttribute('data-view-for'));

    if (viewSwitch && pubList) {
        var switchTrack = viewSwitch.querySelector('.view-switch-track');
        var switchButtons = [].slice.call(viewSwitch.querySelectorAll('.view-switch-btn'));
        var pubItems = [].slice.call(pubList.querySelectorAll('.pub-item'));
        var typeView = document.createElement('div');
        var yearView = document.createElement('div');
        typeView.className = 'pub-view';
        yearView.className = 'pub-view';

        // the existing type groups become the type view
        [].slice.call(pubList.children).forEach(function (child) {
            if (child.classList.contains('pub-group')) { typeView.appendChild(child); }
        });
        pubList.appendChild(typeView);
        pubList.appendChild(yearView);

        var typeHome = pubItems.map(function (item) { return item.parentNode; });
        var yearHome = [];
        var makeGroup = function (title, count) {
            var group = document.createElement('div');
            var heading = document.createElement('h3');
            var countEl = document.createElement('span');
            var list = document.createElement('ul');
            group.className = 'pub-group';
            heading.className = 'pub-group-title';
            countEl.className = 'count';
            list.className = 'pub-list';
            heading.textContent = title + ' ';
            countEl.textContent = '(' + count + ')';
            heading.appendChild(countEl);
            group.appendChild(heading);
            group.appendChild(list);
            yearView.appendChild(group);
            return list;
        };

        // one group per year, newest first (inside a year: journals, conferences, workshops)
        var byYear = {};
        pubItems.forEach(function (item, i) {
            var year = item.getAttribute('data-year');
            if (year) { (byYear[year] = byYear[year] || []).push(i); }
        });
        Object.keys(byYear).sort(function (a, b) { return b - a; }).forEach(function (year) {
            var list = makeGroup(year, byYear[year].length);
            byYear[year].forEach(function (i) { yearHome[i] = list; });
        });

        // papers with no year stay in their type groups ("Under Review", ...) after the years
        [].forEach.call(typeView.querySelectorAll('.pub-group'), function (group) {
            var undated = pubItems.filter(function (item) {
                return item.parentNode.parentNode === group && !item.getAttribute('data-year');
            });
            if (!undated.length) { return; }
            var title = group.querySelector('.pub-group-title').firstChild.textContent.trim();
            var list = makeGroup(title, undated.length);
            undated.forEach(function (item) { yearHome[pubItems.indexOf(item)] = list; });
        });

        var search = document.querySelector('[data-filter="' + viewSwitch.getAttribute('data-view-for') + '"]');
        var showView = function (view) {
            var homes = view === 'year' ? yearHome : typeHome;
            pubItems.forEach(function (item, i) { homes[i].appendChild(item); });   // keeps the page order
            yearView.hidden = view !== 'year';
            typeView.hidden = view === 'year';
            switchTrack.setAttribute('data-active', view);
            switchButtons.forEach(function (button) {
                button.setAttribute('aria-pressed', button.getAttribute('data-view') === view ? 'true' : 'false');
            });
            // let the search re-check which groups have matches in this view
            if (search) { search.dispatchEvent(new Event('input')); }
        };

        switchButtons.forEach(function (button) {
            button.addEventListener('click', function () { showView(button.getAttribute('data-view')); });
        });

        viewSwitch.hidden = false;
        showView('year');

        // a link to one paper (e.g. #pub-c5) should land on it in the year view too
        var target = window.location.hash && document.getElementById(window.location.hash.slice(1));
        if (target && pubList.contains(target)) {
            window.addEventListener('load', function () { target.scrollIntoView(); });
        }
    }

    // 9. Talks: photo viewer. A click on a gallery photo opens it large in a dialog, with
    //    previous / next buttons and the arrow keys; Escape, the close button or a click
    //    on the dark background closes it. Without the script each photo link simply
    //    opens the full-size image.
    var gallery = document.querySelector('.talk-gallery');

    if (gallery && window.HTMLDialogElement) {
        var shots = [].slice.call(gallery.querySelectorAll('a'));
        var viewer = document.createElement('dialog');
        var viewerImg = document.createElement('img');
        var viewerCaption = document.createElement('p');
        var shotIndex = 0;

        viewer.className = 'lightbox';
        viewer.setAttribute('aria-label', 'Photo viewer');
        viewerCaption.className = 'lightbox-caption';
        viewer.appendChild(viewerImg);
        viewer.appendChild(viewerCaption);

        var viewerButton = function (cls, label, icon) {
            var button = document.createElement('button');
            var glyph = document.createElement('span');
            button.type = 'button';
            button.className = 'lightbox-btn ' + cls;
            button.setAttribute('aria-label', label);
            glyph.className = icon;
            glyph.setAttribute('aria-hidden', 'true');
            button.appendChild(glyph);
            viewer.appendChild(button);
            return button;
        };
        var viewerClose = viewerButton('lightbox-close', 'Close', 'ion-ios-close-empty');
        var viewerPrev = viewerButton('lightbox-prev', 'Previous photo', 'ion-ios-arrow-back');
        var viewerNext = viewerButton('lightbox-next', 'Next photo', 'ion-ios-arrow-forward');
        document.body.appendChild(viewer);

        var showShot = function (i) {
            shotIndex = (i + shots.length) % shots.length;
            var link = shots[shotIndex];
            var thumb = link.querySelector('img');
            var caption = link.parentNode.querySelector('figcaption');
            viewerImg.src = link.getAttribute('href');
            viewerImg.alt = thumb ? thumb.alt : '';
            viewerCaption.textContent = (caption ? caption.textContent + ' · ' : '') + (shotIndex + 1) + ' / ' + shots.length;
        };

        shots.forEach(function (link, i) {
            link.addEventListener('click', function (e) {
                e.preventDefault();
                showShot(i);
                viewer.showModal();
            });
        });
        viewerPrev.addEventListener('click', function () { showShot(shotIndex - 1); });
        viewerNext.addEventListener('click', function () { showShot(shotIndex + 1); });
        viewerClose.addEventListener('click', function () { viewer.close(); });
        viewer.addEventListener('click', function (e) {
            if (e.target === viewer) { viewer.close(); }   // a click on the dark background
        });
        viewer.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowLeft') { showShot(shotIndex - 1); }
            if (e.key === 'ArrowRight') { showShot(shotIndex + 1); }
        });
    }
})();
