import datetime, importlib.util, unittest
import feed
import promote

class Validation(unittest.TestCase):
    def test_tag(self):
        self.assertEqual(feed.tag_value('sigamemaker','v2026.12.29.2'),(datetime.date(2026,12,29),2))
        for value in ['v2026.02.30.1','v2026.12.29.01','v2026.12.29.1-rc','siq-pack-v2026.12.29.1','v2026.12.29.1/../']:
            with self.subTest(value=value),self.assertRaises(ValueError):feed.tag_value('sigamemaker',value)
        self.assertEqual(feed.tag_value('siq-pack','siq-pack-v2026.12.29.10')[1],10)
    def test_monotonic_and_immutable(self):
        old={'name':'siq-pack','version':'2026.12.29+gabcdef0','sequence':9,'source_commit':'old'}
        new={**old,'sequence':10,'source_commit':'new'}
        self.assertEqual(feed.previous_selection(new,old,None),old)
        self.assertEqual(feed.previous_selection(new,new,old),old)
        with self.assertRaises(feed.FeedError):feed.previous_selection(old,new,None)
        with self.assertRaises(feed.FeedError):feed.previous_selection({**old,'source_commit':'other'},old,None)
    def test_bad_calver(self):
        for version,seq in [('2026.12.29+gabcdef0',0),('2026.12.29+gabcdef0',True),('2026.13.29+gabcdef0',1),('2026.12.29+gabcdef012',1)]:
            with self.subTest(version=version,seq=seq),self.assertRaises(ValueError):feed.version_value(version,seq)
    def test_dedicated_pages_route(self):
        correct={'cname':'packages.palgogo.com','build_type':'workflow','https_enforced':True,'public':True,'html_url':'https://packages.palgogo.com/'}
        promote.verify_pages_config(correct)
        for change in ({'cname':'blog.palgogo.com'},{'build_type':'legacy'},{'https_enforced':False},{'public':False},{'html_url':'http://packages.palgogo.com/'},{'html_url':'https://blog.palgogo.com/SIGameMaker/'},{'html_url':'https://packages.palgogo.com/SIGameMaker/'}, {'html_url':'https://packages.palgogo.com.evil.example/'}, {'cname':None}):
            with self.subTest(change=change),self.assertRaises(feed.FeedError):promote.verify_pages_config({**correct,**change})
        for url in ('http://blog.palgogo.com/SIGameMaker/', 'http://packages.palgogo.com/', 'https://packages.palgogo.com/palgogo/', 'https://packages.palgogo.com.evil.example/'):
            with self.subTest(url=url),self.assertRaises(feed.FeedError):promote.FixedRedirect().redirect_request(None,None,301,'Moved',{},url)
        self.assertEqual(promote.SITE,'https://packages.palgogo.com/')
if __name__=='__main__':unittest.main()
